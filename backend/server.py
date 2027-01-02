import json
import os
import threading
import time
from pathlib import Path

import sqlalchemy as sa
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from backend.api.activity import register_activity, returned_tasks
from backend.api.team import accounts, audit, jobs, ph, register
from backend.domain.model import (
    Draft,
    check,
    classes,
    digest,
    is_rescuepair_project,
    load_project,
    render,
)
from backend.domain.schema import (
    check_dynamic,
    legacy_project_schema,
    render_dynamic,
    schema_class_names,
)
from backend.infrastructure.database import studio_engine
from backend.infrastructure.storage import Bucket, LocalImageStore, cloud_config
from backend.services.demo_seed import ensure_demo_sandbox
from backend.services.projects import ProjectManager
from backend.services.workflow import append_draft, current, notice, review_data, trail

host = cloud_config()
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
extra_hosts = [
    h.strip()
    for h in os.getenv("STUDIO_ALLOWED_HOSTS", "").split(",")
    if h.strip()
]
allowed_hosts = (
    [host]
    if host
    else extra_hosts
    if extra_hosts
    else ["localhost", "127.0.0.1", "testserver"]
)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=allowed_hosts,
)
manifest = Path(os.getenv("STUDIO_MANIFEST", "private/fixture/manifest.json"))
bucket = Bucket() if host else None
upload_store = bucket or LocalImageStore(
    Path(os.getenv("STUDIO_UPLOAD_DIR", "private/uploads"))
)
if bucket:
    project, items = bucket.project(os.environ["STUDIO_PROJECT"])
elif manifest.is_file():
    project, items = load_project(manifest)
else:
    project, items = "workspace", {}


db = studio_engine(os.getenv("STUDIO_DB", "sqlite:///private/team.sqlite"))
meta = sa.MetaData()
events = sa.Table(
    "revision",
    meta,
    *[sa.Column(k, sa.String, primary_key=True) for k in ("project", "key", "actor")],
    sa.Column("rev", sa.Integer, primary_key=True),
    sa.Column("final", sa.Boolean),
    sa.Column("at", sa.Float),
    sa.Column("data", sa.JSON),
)
meta.create_all(db)
c = events.c

projects = ProjectManager(db, project, items, upload_store)
actor_dependency = register(app, db, project, items, events, host, projects=projects)
j = jobs.c
_presence_lock = threading.Lock()
_presence_map: dict[tuple[str, str], dict[str, float]] = {}
PRESENCE_TTL = 35.0


def _touch_presence(pid: str, key: str, actor: str, *, active: bool = True) -> list[str]:
    now = time.time()
    with _presence_lock:
        bucket_map = _presence_map.setdefault((pid, key), {})
        for k in [u for u, exp in bucket_map.items() if exp <= now]:
            del bucket_map[k]
        if active:
            bucket_map[actor] = now + PRESENCE_TTL
        else:
            bucket_map.pop(actor, None)
        others = sorted(u for u in bucket_map if u != actor)
        if not bucket_map:
            _presence_map.pop((pid, key), None)
        return others


if os.getenv("STUDIO_DEMO") == "1" and not host:
    ensure_demo_sandbox(db, projects, accounts, jobs, ph)


def resolve_project(conn, req: Request | None = None):
    requested = (
        (req.headers.get("x-project") or req.query_params.get("project"))
        if req is not None
        else None
    )
    return projects.resolve(conn, requested)


def assignment(conn, key, u, *, pid=None, pmeta=None, pitems=None):
    pid = pid or project
    pitems = items if pitems is None else pitems
    single_step = bool(pmeta and pmeta.get("workflow") == "single")
    if key not in pitems:
        raise HTTPException(404)
    job = conn.execute(
        sa.select(jobs).where(j.project == pid, j.key == key)
    ).first()

    def latest(actor):
        return conn.execute(
            sa.select(events)
            .where(c.project == pid, c.key == key, c.actor == actor)
            .order_by(c.rev.desc())
            .limit(1)
        ).first()

    if u == "admin":
        it = dict(pitems[key], first=(job.a if job else "admin"))
        own = latest("admin")
        if own:
            return it, "step1", own, None
        existing = conn.execute(
            sa.select(events)
            .where(c.project == pid, c.key == key)
            .order_by(c.final.desc(), c.rev.desc())
            .limit(1)
        ).first()
        return it, "step1", None, existing

    if not job or u not in (job.a, job.b):
        raise HTTPException(403, "Chưa được phân công")
    it = dict(pitems[key], first=job.a)
    independent = it["mode"] == "independent"
    review = not independent and not single_step and bool(job.b) and u != it["first"]

    previous = latest(it["first"]) if review else None
    if review and not (previous and previous.final):
        raise HTTPException(403, "Đang chờ bước 1")
    step = (
        "independent_" + ("A" if u == job.a else "B")
        if independent
        else "reviewed"
        if review
        else "step1"
    )
    return it, step, latest(u), previous


def can_view_image(conn, key, u, *, pid=None, pmeta=None, pitems=None):
    pid = pid or project
    pitems = items if pitems is None else pitems
    single_step = bool(pmeta and pmeta.get("workflow") == "single")
    if key not in pitems:
        raise HTTPException(404)
    if u == "admin":
        return pitems[key]
    job = conn.execute(
        sa.select(j.a, j.b).where(j.project == pid, j.key == key)
    ).first()
    if not job or u not in (job.a, job.b):
        raise HTTPException(403, "Chưa được phân công")
    it = pitems[key]
    if it["mode"] != "independent" and not single_step and job.b and u != job.a:
        first_final = conn.scalar(
            sa.select(c.final)
            .where(c.project == pid, c.key == key, c.actor == job.a)
            .order_by(c.rev.desc())
            .limit(1)
        )
        if not first_final:
            raise HTTPException(403, "Đang chờ bước 1")
    return it


@app.get("/api")
def queue(req: Request, u=actor_dependency):
    with db.connect() as conn:
        pid, pmeta, pitems = resolve_project(conn, req)
        single_step = pmeta.get("workflow") == "single"
        list_order = {k: i for i, k in enumerate(pitems)}
        mine = conn.execute(
            sa.select(jobs).where(j.project == pid, sa.or_(j.a == u, j.b == u))
        ).all()
        state = {
            (r.key, r.actor): r.final
            for r in conn.execute(
                sa.select(c.key, c.actor, c.final)
                .join_from(
                    events, jobs, sa.and_(j.project == c.project, j.key == c.key)
                )
                .where(
                    c.project == pid,
                    current(events),
                    sa.or_(c.actor == u, sa.and_(j.b == u, c.actor == j.a, c.final)),
                )
            )
        }
        returned = returned_tasks(conn, audit, pid, u)
        tasks = []
        for job in sorted(mine, key=lambda r: list_order.get(r.key, 0)):
            if job.key not in pitems:
                continue
            mode = pitems[job.key]["mode"]
            review = not single_step and bool(job.b) and job.b == u and mode != "independent"
            if review and not state.get((job.key, job.a)):
                continue
            status = state.get((job.key, u))
            tasks.append(
                {
                    "id": job.key,
                    "mode": mode,
                    "review": review,
                    "returned": job.key in returned and not status,
                    "sides": list(pitems[job.key]["images"]),
                    "state": "todo"
                    if status is None
                    else "done"
                    if status
                    else "draft",
                }
            )
        return {
            "project": pid,
            "project_name": pmeta.get("name", ""),
            "workflow": pmeta.get("workflow", "two_step"),
            "schema": pmeta.get("schema"),
            "tasks": tasks,
        }


@app.get("/api/task/{key}")
def task(key: str, req: Request, u=actor_dependency):
    with db.begin() as conn:
        pid, pmeta, pitems = resolve_project(conn, req)
        it, step, last, prev = assignment(
            conn, key, u, pid=pid, pmeta=pmeta, pitems=pitems
        )
        if prev and u != "admin":
            conn.execute(
                jobs.update()
                .where(j.project == pid, j.key == key, j.b == u)
                .values(started=True)
            )
        rows = trail(conn, audit, pid, key)
        if (
            prev
            and u != "admin"
            and not any(
                r.action == "review_start"
                and r.payload.get("parent") == [it["first"], prev.rev]
                for r in rows
            )
        ):
            conn.execute(
                audit.insert().values(
                    project=pid,
                    actor=u,
                    at=time.time(),
                    action="review_start",
                    payload={"name": key, "parent": [it["first"], prev.rev]},
                )
            )
        props = it.get("proposals", [])
        data = (
            last.data
            if last
            else review_data(prev.data)
            if prev
            else Draft(
                boxes=[
                    {
                        "id": p["side"] + "-ai" + str(i),
                        "cls": p["cls"],
                        "xy": p["xy"],
                        "side": p["side"],
                        "shape": p.get("shape", "bbox"),
                        "points": p.get("points", []),
                        "angle": p.get("angle", 0.0),
                        "confidence": p.get("confidence"),
                        "source": i,
                        "decision": "pending",
                    }
                    for i, p in enumerate(props)
                ]
            ).model_dump()
        )
        is_legacy = pmeta.get("is_legacy", True)
        is_rescuepair = is_rescuepair_project(pmeta)
        has_instruction = bool(str(it.get("instruction") or "").strip())
        schema = (
            {
                **legacy_project_schema(it["ontology"], "real" in it["images"]),
                "guidelines": (pmeta.get("schema") or {}).get("guidelines", ""),
            }
            if is_legacy
            else pmeta["schema"]
        )
        class_list = (
            classes(it["ontology"]) if is_legacy else schema_class_names(schema)
        )
        sample_tags = projects.get_sample_tags(conn, pid, key)
        return {
            "id": key,
            "step": step,
            "notice": notice(rows, u) if not (last and last.final) else "",
            "classes": class_list,
            "ontology": it["ontology"],
            "schema": schema,
            "is_legacy": is_legacy,
            "is_rescuepair": is_rescuepair,
            "has_instruction": has_instruction,
            "sizes": {s: v["size"] for s, v in it["images"].items()},
            "proposals": props,
            "rev": last.rev if last else 0,
            "final": bool(last and last.final),
            "data": data,
            "tags": sample_tags,
            "guidelines": schema.get("guidelines", ""),
            "baseline_boxes": prev.data.get("boxes", []) if prev else None,
            "instruction": (it.get("instruction") or "Chưa có yêu cầu sinh")
            if data.get("revealed")
            else None,
            "run": it.get("run") if it["mode"] == "assisted" else None,
        }


@app.get("/api/image/{key}/{side}")
def image(key: str, side: str, req: Request, u=actor_dependency):
    with db.connect() as conn:
        pid, pmeta, pitems = resolve_project(conn, req)
        it = can_view_image(conn, key, u, pid=pid, pmeta=pmeta, pitems=pitems)
    return serve_image(it, side, is_legacy=pmeta.get("is_legacy", True))


def serve_image(it, side, is_legacy=True):
    if side not in it["images"]:
        raise HTTPException(404)
    info = it["images"][side]
    if not is_legacy:
        data = upload_store.image(info["sha256"])
    elif bucket:
        data = bucket.image(info["sha256"])
    else:
        data = (manifest.parent / info["file"]).read_bytes()
        if digest(data) != info["sha256"]:
            raise HTTPException(409, "Ảnh đã thay đổi")
    return Response(
        data,
        media_type="image/png"
        if data.startswith(b"\x89PNG")
        else "image/jpeg"
        if data.startswith(b"\xff")
        else "image/webp",
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/instruction/{key}")
def instruction(key: str, req: Request, u=actor_dependency):
    with db.connect() as conn:
        pid, pmeta, pitems = resolve_project(conn, req)
        return assignment(conn, key, u, pid=pid, pmeta=pmeta, pitems=pitems)[0].get(
            "instruction", "Chưa có yêu cầu sinh"
        )


@app.put("/api/task/{key}")
def save(key: str, rev: int, submit: bool, d: Draft, req: Request, u=actor_dependency):
    try:
        with db.begin() as conn:
            pid, pmeta, pitems = resolve_project(conn, req)
            single_step = pmeta.get("workflow") == "single"
            if u == "admin":
                existing_job = conn.execute(
                    sa.select(j.key).where(j.project == pid, j.key == key)
                ).first()
                if not existing_job:
                    conn.execute(
                        jobs.insert().values(
                            project=pid,
                            key=key,
                            a="admin",
                            b="",
                            started=True,
                            version=1,
                        )
                    )
            else:
                conn.execute(
                    jobs.update()
                    .where(j.project == pid, j.key == key, sa.or_(j.a == u, j.b == u))
                    .values(started=True)
                )
            it, _step, last, prev = assignment(
                conn, key, u, pid=pid, pmeta=pmeta, pitems=pitems
            )
            if rev != (last.rev if last else 0) or last and last.final:
                raise HTTPException(409, "Bản đã thay đổi hoặc đã khóa")
            is_review_step = (prev is not None) and (u != "admin") and (not single_step)
            if is_rescuepair_project(pmeta):
                check(d, it, is_review_step, submit)
            else:
                check_dynamic(d, it, pmeta["schema"], is_review_step, submit)
            conn.execute(
                events.insert().values(
                    project=pid,
                    key=key,
                    actor=u,
                    rev=rev + 1,
                    at=time.time(),
                    data=d.model_dump(mode="json"),
                    final=submit,
                )
            )
            if submit and _step == "step1" and not single_step:
                reviewer = conn.scalar(
                    sa.select(j.b).where(j.project == pid, j.key == key)
                )
                if reviewer:
                    prior = conn.scalar(
                        sa.select(sa.func.max(c.rev)).where(
                            c.project == pid, c.key == key, c.actor == reviewer
                        )
                    )
                    conn.execute(
                        audit.insert().values(
                            project=pid,
                            actor=u,
                            at=time.time(),
                            action="review",
                            payload={"name": key, "step": 2, "targets": [reviewer]},
                        )
                    )
                    if prior:
                        conn.execute(
                            audit.insert().values(
                                project=pid,
                                actor=u,
                                at=time.time(),
                                action="review_seed",
                                payload={"name": key, "target": [reviewer, prior + 1]},
                            )
                        )
                        append_draft(
                            conn,
                            events,
                            pid,
                            key,
                            reviewer,
                            prior + 1,
                            review_data(d.model_dump(mode="json")),
                        )
        return rev + 1
    except sa.exc.IntegrityError:
        raise HTTPException(409, "Xung đột phiên bản")


@app.post("/api/presence/{key}")
def presence_ping(key: str, req: Request, u=actor_dependency):
    with db.connect() as conn:
        pid, _, pitems = resolve_project(conn, req)
        if key not in pitems:
            raise HTTPException(404)
    others = _touch_presence(pid, key, u, active=True)
    return {"active_others": others}


@app.delete("/api/presence/{key}")
def presence_leave(key: str, req: Request, u=actor_dependency):
    with db.connect() as conn:
        pid, _, _ = resolve_project(conn, req)
    _touch_presence(pid, key, u, active=False)
    return True


@app.get("/api/export")
def export(req: Request, u=actor_dependency):
    records = []
    with db.connect() as conn:
        pid, pmeta, pitems = resolve_project(conn, req)
        is_rescuepair = is_rescuepair_project(pmeta)
        schema = pmeta.get("schema")
        for key in conn.scalars(
            sa.select(c.key)
            .where(c.actor == u, c.project == pid, c.final, current(events))
            .order_by(c.key)
        ).all():
            it, step, last, prev = assignment(
                conn, key, u, pid=pid, pmeta=pmeta, pitems=pitems
            )
            d = Draft(**last.data)
            if is_rescuepair:
                check(d, it, prev is not None, True)
            else:
                check_dynamic(d, it, schema, prev is not None, True)
            users = [it["first"], u] if prev else [u]
            minutes = (d.seconds + (prev.data["seconds"] if prev else 0)) / 60
            label = (
                render(it, d, step, users, minutes)
                if is_rescuepair
                else render_dynamic(it, d, step, users, minutes, schema)
            )
            records.append(
                {
                    "label": label,
                    "evidence": {
                        "input": {k: v for k, v in it.items() if k != "first"},
                        "revision": last.rev,
                        "parent": prev.rev if prev else None,
                        "submitted": last.at,
                        "draft": last.data,
                    },
                }
            )
    raw = json.dumps(
        records, sort_keys=True, ensure_ascii=False, separators=(",", ":")
    ).encode()
    return {
        "sandbox": True,
        "manifest_sha256": pid,
        "records_sha256": digest(raw),
        "records": records,
    }


register_activity(
    app,
    db,
    project,
    items,
    actor_dependency,
    jobs,
    audit,
    events,
    assignment,
    serve_image,
    projects=projects,
)

app.mount("/", StaticFiles(directory="dist", html=True))
