"""Operational pilot reports. Keep both original submissions immutable."""

import json
import secrets
import time
from collections import Counter

import sqlalchemy as sa
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field, SecretStr

from backend.domain.model import Draft, check, digest, merged_record, render
from backend.services.workflow import FORKS, current, register_workflow


class Password(BaseModel):
    current: SecretStr = Field(min_length=12, max_length=128)
    replacement: SecretStr = Field(min_length=12, max_length=128)


def register_ops(
    app,
    db,
    project,
    items,
    events,
    auth,
    manager,
    accounts,
    sessions,
    jobs,
    audit,
    ph,
    hashed,
    log,
    throttle,
):
    register_workflow(app, db, project, items, events, auth, jobs, audit)
    e, m, j = events.c, accounts.c, jobs.c

    @app.post("/api/password")
    def password(body: Password, req: Request, u=auth):
        throttle(req.client.host, "password:" + u, time.time())
        old, new = body.current.get_secret_value(), body.replacement.get_secret_value()
        if old == new:
            raise HTTPException(422, "Hãy chọn mật khẩu khác")
        with db.begin() as conn:
            stored = conn.scalar(sa.select(m.password).where(m.name == u, m.active))
            if not stored:
                raise HTTPException(401)
            try:
                ph.verify(stored, old)
            except VerifyMismatchError:
                raise HTTPException(403, "Mật khẩu hiện tại không đúng") from None
            if not conn.execute(
                accounts.update()
                .where(m.name == u, m.password == stored, m.active)
                .values(password=ph.hash(new))
            ).rowcount:
                raise HTTPException(409)
            conn.execute(sessions.delete().where(sessions.c.name == u))
            conn.execute(
                audit.insert().values(
                    project=project,
                    at=time.time(),
                    actor=u,
                    action="password",
                    payload={"name": u},
                )
            )
        return True

    @app.post("/api/members/{name}/recover")
    def recover(name: str, _=manager):
        if name == "admin":
            raise HTTPException(403)
        code = secrets.token_urlsafe(24)
        with db.begin() as conn:
            if not conn.execute(
                accounts.update()
                .where(m.name == name, m.active, m.role != "admin")
                .values(password=None, invite=hashed(code), expiry=time.time() + 3600)
            ).rowcount:
                raise HTTPException(404)
            conn.execute(sessions.delete().where(sessions.c.name == name))
            log(conn, "recover", {"name": name})
        return {"code": code}

    @app.get("/api/history/{key}")
    def history(key: str, u=auth):
        with db.connect() as conn:
            if not conn.scalar(
                sa.select(j.key).where(
                    j.project == project, j.key == key, sa.or_(j.a == u, j.b == u)
                )
            ):
                raise HTTPException(403)
            rs = conn.execute(
                sa.select(events)
                .where(e.project == project, e.key == key, e.actor == u)
                .order_by(e.rev.desc())
                .limit(30)
            )
            return [
                {
                    "rev": r.rev,
                    "at": r.at,
                    "final": r.final,
                    "boxes": len(r.data["boxes"]),
                    "notes": r.data["notes"],
                    "data": r.data,
                }
                for r in rs
            ]

    def snapshot(conn):
        assignments = {
            r.key: r for r in conn.execute(sa.select(jobs).where(j.project == project))
        }
        revisions = conn.execute(
            sa.select(e.key, e.actor, sa.func.max(e.rev))
            .where(e.project == project)
            .group_by(e.key, e.actor)
        )
        started = {(r[0], r[1]) for r in revisions}
        finals = {
            (r.key, r.actor): r
            for r in conn.execute(
                sa.select(events).where(e.project == project, e.final, current(events))
            )
        }
        return assignments, started, finals

    def summary(d):
        return {
            "status": d.get("status") or d.get("view"),
            "counts": Counter(
                b["cls"]
                for b in d["boxes"]
                if b["decision"] != "rejected" and b["valid"] == "true"
            ),
        }

    @app.get("/api/insights")
    def insights(_=manager):
        with db.connect() as conn:
            assigned, started, final = snapshot(conn)
            stats = {
                name: {"name": name, "submitted": 0, "seconds": 0}
                for name in conn.scalars(
                    sa.select(m.name).where(m.role != "admin").order_by(m.name)
                )
            }
            logs = [
                {
                    "at": r.at,
                    "actor": r.actor,
                    "action": r.action,
                    "target": r.payload.get("name")
                    or str(len(r.payload.get("keys", {}))) + " mẫu",
                }
                for r in conn.execute(
                    sa.select(audit)
                    .where(audit.c.project == project)
                    .order_by(audit.c.id.desc())
                    .limit(100)
                )
            ]
        rows, comparisons, decisions = [], [], Counter()
        for key, it in items.items():
            job = assigned.get(key)
            a, b = (job.a, job.b) if job else ("", "")
            left, right = final.get((key, a)), final.get((key, b))
            independent = it["mode"] == "independent"
            stage = (
                "unassigned"
                if not job
                else "done"
                if left and right
                else "review"
                if left and not independent
                else "draft"
                if (key, a) in started or (key, b) in started
                else "todo"
            )
            rows.append(
                {
                    "id": key,
                    "mode": it["mode"],
                    "batch": it.get("batch", "Pilot"),
                    "a": a,
                    "b": b,
                    "stage": stage,
                    "version": job.version if job else 0,
                    "images": len(it["images"]),
                    "run": it.get("run"),
                }
            )
            for r in [left, right]:
                if r and r.actor in stats:
                    stats[r.actor]["submitted"] += 1
                    stats[r.actor]["seconds"] += r.data["seconds"]
            if left and it["mode"] == "assisted":
                decisions.update(
                    x["decision"] for x in left.data["boxes"] if x["source"] is not None
                )
            if independent and left and right:
                comparisons.append(
                    {
                        "id": key,
                        "left": summary(left.data),
                        "right": summary(right.data),
                    }
                )
        return {
            "project": project,
            "rows": rows,
            "members": list(stats.values()),
            "audit": logs,
            "decisions": decisions,
            "comparisons": comparisons,
        }

    @app.get("/api/release")
    def release(_=manager):
        with db.connect() as conn:
            assigned, _, final = snapshot(conn)
        records = []
        for key, it in items.items():
            job = assigned.get(key)
            if not job:
                continue
            a, b = final.get((key, job.a)), final.get((key, job.b))
            if not (a and b):
                continue
            independent = it["mode"] == "independent"
            for r, step in [
                (a, "independent_A" if independent else "step1"),
                (b, "independent_B" if independent else "reviewed"),
            ]:
                draft = Draft.model_validate(r.data)
                check(draft, it, step == "reviewed", True)
                pair = step == "reviewed"
                label = render(
                    it,
                    draft,
                    step,
                    [job.a, job.b] if pair else [r.actor],
                    (draft.seconds + (a.data["seconds"] if pair else 0)) / 60,
                )
                records.append(
                    {
                        "label": label,
                        "revision": r.rev,
                        "at": r.at,
                        "ontology": it["ontology"],
                        "images": {k: v["sha256"] for k, v in it["images"].items()},
                        "run": it.get("run"),
                        "report_sha256": it.get("report_sha256"),
                        "draft": r.data,
                    }
                )
        raw = json.dumps(
            records, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        ).encode()
        return {
            "sandbox": True,
            "manifest_sha256": project,
            "records_sha256": digest(raw),
            "records": records,
            "incomplete": len(items) - len(records) // 2,
        }

    @app.post("/api/preflight")
    def preflight(body: list[dict], _=manager):
        from backend.domain.model import parse_manifest

        try:
            if len(body) > 5500 or any(
                i.get("split", "pilot") not in ("pilot", "train", "dev", "validation")
                for i in body
            ):
                raise ValueError
            _, samples = parse_manifest(json.dumps(body, allow_nan=False).encode())
            seen = set()
            for item in samples.values():
                hashes = tuple(it["sha256"] for _, it in sorted(item["images"].items()))
                if hashes in seen or len(set(hashes)) != len(hashes):
                    raise ValueError
                seen.add(hashes)
        except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
            raise HTTPException(
                422,
                "Kiểm tra ID, split, ảnh trùng, kích thước, SHA-256 và box trong manifest.",
            ) from None
        return {
            "count": len(body),
            "boxes": sum(len(i.get("proposals", [])) for i in body),
            "independent": sum(i["mode"] == "independent" for i in body),
        }

    def schedule(conn):
        members = dict(
            conn.execute(
                sa.select(m.name, m.role)
                .where(m.active, m.password.is_not(None), m.role != "admin")
                .order_by(m.name)
            ).all()
        )
        existing = {
            r.key: r for r in conn.execute(sa.select(jobs).where(j.project == project))
        }
        first = Counter(r.a for r in existing.values())
        second = Counter(r.b for r in existing.values())
        pairs = Counter((r.a, r.b) for r in existing.values())
        rows = []
        pending = 0
        for key, it in sorted(items.items()):
            if key in existing:
                continue
            pending += 1
            role = "annotator" if it["mode"] == "independent" else "reviewer"
            choices = [
                (a, b)
                for a in members
                if members[a] in ("both", "annotator")
                for b in members
                if b != a and members[b] in ("both", role)
            ]
            if not choices:
                continue
            a, b = min(
                choices,
                key=lambda ab: (
                    first[ab[0]] + second[ab[1]],
                    first[ab[0]] + second[ab[0]] + first[ab[1]] + second[ab[1]],
                    pairs[ab],
                    ab,
                ),
            )
            first[a] += 1
            second[b] += 1
            pairs[a, b] += 1
            rows.append({"id": key, "a": a, "b": b, "mode": it["mode"]})
        return {"rows": rows, "pending": pending - len(rows)}

    @app.get("/api/plan")
    def preview(_=manager):
        with db.connect() as conn:
            return schedule(conn)

    @app.post("/api/plan")
    def allocate(body: dict, _=manager):
        try:
            with db.begin() as conn:
                rows = schedule(conn)["rows"]
                if not rows or body.get("rows") != rows:
                    raise HTTPException(409, "Hãy tải lại phân công.")
                conn.execute(
                    jobs.insert(),
                    [
                        {
                            "project": project,
                            "key": r["id"],
                            "a": r["a"],
                            "b": r["b"],
                            "started": False,
                            "version": 1,
                        }
                        for r in rows
                    ],
                )
                log(conn, "auto_assign", {"keys": rows})
        except sa.exc.IntegrityError:
            raise HTTPException(409, "Phân công đã thay đổi.") from None
        return {"count": len(rows)}

    @app.post("/api/transfer/{key}")
    def transfer(key: str, body: dict, _=manager):
        old, new, version = body.get("from"), body.get("to"), body.get("version")
        reason = body.get("reason")
        if (
            key not in items
            or type(version) is not int
            or not isinstance(old, str)
            or not isinstance(new, str)
            or not isinstance(reason, str)
            or not 0 < len(reason.strip()) <= 2000
        ):
            raise HTTPException(422, "Kiểm tra người nhận, phiên bản và lý do.")
        with db.begin() as conn:
            # Same row lock as save(). Reject stale dialogs and roll back on error.
            scope = (j.project == project, j.key == key)
            if not conn.execute(
                jobs.update()
                .where(*scope, j.started, j.version == version)
                .values(version=j.version + 1)
            ).rowcount:
                raise HTTPException(409, "Phân công đã thay đổi. Hãy tải lại.")
            job = conn.execute(sa.select(jobs).where(*scope)).one()
            if old not in (job.a, job.b) or new in (job.a, job.b):
                raise HTTPException(422, "Người nhận phải khác cả hai người hiện tại.")
            blind = items[key]["mode"] == "independent"
            slot = "a" if job.a == old else "b"
            role = "annotator" if blind or slot == "a" else "reviewer"
            member = conn.scalar(
                sa.select(m.role)
                .where(m.name == new, m.active, m.password.is_not(None))
                .with_for_update()
            )
            if member not in ("both", role):
                raise HTTPException(422, "Người nhận chưa kích hoạt hoặc sai vai trò.")
            history = (e.project == project, e.key == key)
            last = conn.execute(
                sa.select(events)
                .where(*history, e.actor == old)
                .order_by(e.rev.desc())
                .limit(1)
            ).first()
            if last and last.final:
                raise HTTPException(409, "Không thể chuyển lượt đã nộp.")
            if conn.scalar(sa.select(e.rev).where(*history, e.actor == new).limit(1)):
                raise HTTPException(
                    409, "Người nhận đã từng lưu mẫu này. Hãy chọn người khác."
                )
            copied = bool(last and not blind)
            if copied:
                draft = dict(
                    last.data, seconds=0, pause=0, scanned=False, revealed=False
                )
                conn.execute(
                    events.insert().values(
                        project=project,
                        key=key,
                        actor=new,
                        rev=1,
                        at=time.time(),
                        final=False,
                        data=draft,
                    )
                )
            conn.execute(jobs.update().where(*scope).values(**{slot: new}))
            log(
                conn,
                "transfer",
                {
                    "name": key,
                    "previous": old,
                    "replacement": new,
                    "slot": slot,
                    "reason": reason.strip(),
                    "source_revision": last.rev if last else None,
                    "copied": copied,
                    "version": version + 1,
                },
            )
        return {"version": version + 1, "copied": copied}

    def decisions_for(conn):
        result = {}
        for action, v in conn.execute(
            sa.select(audit.c.action, audit.c.payload)
            .where(audit.c.project == project, audit.c.action.in_(("resolve", *FORKS)))
            .order_by(audit.c.id)
        ):
            if action == "resolve":
                result[v["name"]] = v
            else:
                result.pop(v["name"], None)
        return result

    @app.get("/api/decisions")
    def comparisons(_=manager):
        with db.connect() as conn:
            assigned, _, final = snapshot(conn)
            saved = decisions_for(conn)
            return [
                {
                    "id": k,
                    "mode": items[k]["mode"],
                    "batch": items[k].get("batch", "Pilot"),
                    "a": r.a,
                    "b": r.b,
                    "parents": [final[k, r.a].rev, final[k, r.b].rev],
                    "left": final[k, r.a].data,
                    "right": final[k, r.b].data,
                    "decision": saved.get(k),
                }
                for k, r in sorted(assigned.items())
                if k in items and (k, r.a) in final and (k, r.b) in final
            ]

    @app.post("/api/decisions/{key}")
    def resolve(key: str, body: dict, _=manager):
        reason = body.get("reason")
        if (
            body.get("choice") not in ("left", "right", "merged")
            or not isinstance(reason, str)
            or not 0 < len(reason.strip()) <= 2000
        ):
            raise HTTPException(422, "Chọn bản và ghi lý do.")
        with db.begin() as conn:
            if (
                key not in items
                or not conn.execute(
                    jobs.update()
                    .where(j.project == project, j.key == key, j.started)
                    .values(started=True)
                ).rowcount
            ):
                raise HTTPException(409, "Chưa đủ hai bản nộp.")
            job = conn.execute(
                sa.select(jobs).where(j.project == project, j.key == key)
            ).one()
            finals = {
                r.actor: r
                for r in conn.execute(
                    sa.select(events).where(
                        e.project == project, e.key == key, e.final, current(events)
                    )
                )
            }
            if key in decisions_for(conn) or not {job.a, job.b} <= finals.keys():
                raise HTTPException(409, "Đã khóa hoặc chưa đủ hai bản nộp.")
            parents = [finals[job.a].rev, finals[job.b].rev]
            if body.get("parents", parents) != parents:
                raise HTTPException(409, "Bản nộp đã thay đổi, hãy tải lại.")
            decision = {
                "name": key,
                "choice": body["choice"],
                "reason": reason.strip(),
                "parents": parents,
            }
            if decision["choice"] == "merged":
                decision.update(base=body.get("base"), picks=body.get("picks"))
                sources = [
                    {
                        "revision": finals[u].rev,
                        "draft": finals[u].data,
                        "label": {"annotation": {"annotators": [u]}},
                    }
                    for u in (job.a, job.b)
                ]
                try:
                    merged_record(items[key], sources, decision)
                except ValueError as exc:
                    raise HTTPException(
                        422, "Kiểm tra bản nền và các box được chọn."
                    ) from exc
            log(conn, "resolve", decision)
        return True

    @app.get("/api/locked")
    def locked(_=manager):
        bundle = release(_)
        with db.connect() as conn:
            saved = decisions_for(conn)
        if bundle["incomplete"] or not items.keys() <= saved.keys():
            raise HTTPException(409, "Cần chốt tất cả mẫu trước khi xuất.")
        chosen = []
        for idx, k in enumerate(items):
            d = saved[k]
            pair = bundle["records"][2 * idx : 2 * idx + 2]
            if "parents" in d and d["parents"] != [r["revision"] for r in pair]:
                raise HTTPException(409, "Phiên bản đã thay đổi, hãy xuất lại.")
            chosen.append(
                {
                    "id": k,
                    "decision": d,
                    "record": merged_record(
                        items[k], bundle["records"][2 * idx : 2 * idx + 2], d
                    )
                    if d["choice"] == "merged"
                    else bundle["records"][2 * idx + int(d["choice"] == "right")],
                }
            )
        bundle["selected"] = chosen
        bundle["selected_sha256"] = digest(
            json.dumps(chosen, sort_keys=True, separators=(",", ":")).encode()
        )
        return bundle
