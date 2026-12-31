import json
import os
import time
from pathlib import Path

import sqlalchemy as sa
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from backend.api.activity import register_activity, returned_tasks
from backend.api.team import audit, jobs, register
from backend.domain.model import Draft, check, classes, digest, load_project, render
from backend.infrastructure.database import studio_engine
from backend.infrastructure.storage import Bucket, cloud_config
from backend.services.workflow import append_draft, current, notice, review_data, trail

host = cloud_config()
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=[host] if host else ["localhost", "127.0.0.1", "testserver"],
)
manifest = Path(os.getenv("STUDIO_MANIFEST", "private/fixture/manifest.json"))
bucket = Bucket() if host else None
project, items = (
    bucket.project(os.environ["STUDIO_PROJECT"]) if bucket else load_project(manifest)
)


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


actor_dependency = register(app, db, project, items, events, host)
j = jobs.c


def assignment(conn, key, u):
    if key not in items:
        raise HTTPException(404)
    job = conn.execute(
        sa.select(jobs).where(j.project == project, j.key == key)
    ).first()
    if not job or u not in (job.a, job.b):
        raise HTTPException(403, "Chưa được phân công")
    it = dict(items[key], first=job.a)
    independent = it["mode"] == "independent"
    review = not independent and u != it["first"]

    def latest(actor):
        return conn.execute(
            sa.select(events)
            .where(c.project == project, c.key == key, c.actor == actor)
            .order_by(c.rev.desc())
            .limit(1)
        ).first()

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


def can_view_image(conn, key, u):
    if key not in items:
        raise HTTPException(404)
    job = conn.execute(
        sa.select(j.a, j.b).where(j.project == project, j.key == key)
    ).first()
    if not job or u not in (job.a, job.b):
        raise HTTPException(403, "Chưa được phân công")
    it = items[key]
    if it["mode"] != "independent" and u != job.a:
        first_final = conn.scalar(
            sa.select(c.final)
            .where(c.project == project, c.key == key, c.actor == job.a)
            .order_by(c.rev.desc())
            .limit(1)
        )
        if not first_final:
            raise HTTPException(403, "Đang chờ bước 1")
    return it


@app.get("/api")
def queue(u=actor_dependency):
    with db.connect() as conn:
        list_order = {k: i for i, k in enumerate(items)}
        mine = conn.execute(
            sa.select(jobs).where(j.project == project, sa.or_(j.a == u, j.b == u))
        ).all()
        state = {
            (r.key, r.actor): r.final
            for r in conn.execute(
                sa.select(c.key, c.actor, c.final)
                .join_from(
                    events, jobs, sa.and_(j.project == c.project, j.key == c.key)
                )
                .where(
                    c.project == project,
                    current(events),
                    sa.or_(c.actor == u, sa.and_(j.b == u, c.actor == j.a, c.final)),
                )
            )
        }
        returned = returned_tasks(conn, audit, project, u)
        tasks = []
        for job in sorted(mine, key=lambda r: list_order[r.key]):
            mode = items[job.key]["mode"]
            review = job.b == u and mode != "independent"
            if review and not state.get((job.key, job.a)):
                continue
            status = state.get((job.key, u))
            tasks.append(
                {
                    "id": job.key,
                    "mode": mode,
                    "review": review,
                    "returned": job.key in returned and not status,
                    "sides": list(items[job.key]["images"]),
                    "state": "todo"
                    if status is None
                    else "done"
                    if status
                    else "draft",
                }
            )
        return {"project": project, "tasks": tasks}


@app.get("/api/task/{key}")
def task(key: str, u=actor_dependency):
    with db.begin() as conn:
        it, step, last, prev = assignment(conn, key, u)
        if prev:
            conn.execute(
                jobs.update()
                .where(j.project == project, j.key == key, j.b == u)
                .values(started=True)
            )
        rows = trail(conn, audit, project, key)
        if prev and not any(
            r.action == "review_start"
            and r.payload.get("parent") == [it["first"], prev.rev]
            for r in rows
        ):
            conn.execute(
                audit.insert().values(
                    project=project,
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
                        "source": i,
                        "decision": "pending",
                    }
                    for i, p in enumerate(props)
                ]
            ).model_dump()
        )
        return {
            "id": key,
            "step": step,
            "notice": notice(rows, u) if not (last and last.final) else "",
            "classes": classes(it["ontology"]),
            "ontology": it["ontology"],
            "sizes": {s: v["size"] for s, v in it["images"].items()},
            "proposals": props,
            "rev": last.rev if last else 0,
            "final": bool(last and last.final),
            "data": data,
            "baseline_boxes": prev.data.get("boxes", []) if prev else None,
            "instruction": it.get("instruction", "Chưa có yêu cầu sinh")
            if data.get("revealed")
            else None,
            "run": it.get("run") if it["mode"] == "assisted" else None,
        }


@app.get("/api/image/{key}/{side}")
def image(key: str, side: str, u=actor_dependency):
    with db.connect() as conn:
        it = can_view_image(conn, key, u)
    return serve_image(it, side)


def serve_image(it, side):
    if side not in it["images"]:
        raise HTTPException(404)
    info = it["images"][side]
    if bucket:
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
def instruction(key: str, u=actor_dependency):
    with db.connect() as conn:
        return assignment(conn, key, u)[0].get("instruction", "Chưa có yêu cầu sinh")


@app.put("/api/task/{key}")
def save(key: str, rev: int, submit: bool, d: Draft, u=actor_dependency):
    try:
        with db.begin() as conn:
            conn.execute(
                jobs.update()
                .where(j.project == project, j.key == key, sa.or_(j.a == u, j.b == u))
                .values(started=True)
            )
            it, _step, last, prev = assignment(conn, key, u)
            if rev != (last.rev if last else 0) or last and last.final:
                raise HTTPException(409, "Bản đã thay đổi hoặc đã khóa")
            check(d, it, prev is not None, submit)
            conn.execute(
                events.insert().values(
                    project=project,
                    key=key,
                    actor=u,
                    rev=rev + 1,
                    at=time.time(),
                    data=d.model_dump(mode="json"),
                    final=submit,
                )
            )
            if submit and _step == "step1":
                reviewer = conn.scalar(
                    sa.select(j.b).where(j.project == project, j.key == key)
                )
                prior = conn.scalar(
                    sa.select(sa.func.max(c.rev)).where(
                        c.project == project, c.key == key, c.actor == reviewer
                    )
                )
                conn.execute(
                    audit.insert().values(
                        project=project,
                        actor=u,
                        at=time.time(),
                        action="review",
                        payload={"name": key, "step": 2, "targets": [reviewer]},
                    )
                )
                if prior:
                    conn.execute(
                        audit.insert().values(
                            project=project,
                            actor=u,
                            at=time.time(),
                            action="review_seed",
                            payload={"name": key, "target": [reviewer, prior + 1]},
                        )
                    )
                    append_draft(
                        conn,
                        events,
                        project,
                        key,
                        reviewer,
                        prior + 1,
                        review_data(d.model_dump(mode="json")),
                    )
        return rev + 1
    except sa.exc.IntegrityError:
        raise HTTPException(409, "Xung đột phiên bản")


@app.get("/api/export")
def export(u=actor_dependency):
    records = []
    with db.connect() as conn:
        for key in conn.scalars(
            sa.select(c.key)
            .where(c.actor == u, c.project == project, c.final, current(events))
            .order_by(c.key)
        ).all():
            it, step, last, prev = assignment(conn, key, u)
            d = Draft(**last.data)
            check(d, it, prev is not None, True)
            users = [it["first"], u] if prev else [u]
            records.append(
                {
                    "label": render(
                        it,
                        d,
                        step,
                        users,
                        (d.seconds + (prev.data["seconds"] if prev else 0)) / 60,
                    ),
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
        "manifest_sha256": project,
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
)

app.mount("/", StaticFiles(directory="dist", html=True))
