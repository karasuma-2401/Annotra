"""Append-only task corrections. Serialize transitions on the same job row as save."""

import hashlib
import time

import sqlalchemy as sa
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field

CHANGES = (
    "recall",
    "return",
    "request",
    "deny",
    "reopen1",
    "reopen2",
    "fork1",
    "fork2",
)
FORKS = ("fork1", "fork2")


class Change(BaseModel):
    action: str
    token: str
    reason: str = Field(default="", max_length=2000)


def current(events):
    """Only the latest revision per (project, task, actor) counts toward completion."""
    e = events.c
    later = events.alias().c
    return ~sa.exists().where(
        later.project == e.project,
        later.key == e.key,
        later.actor == e.actor,
        later.rev > e.rev,
    )


def pending(conn, audit, project):
    a = audit.c
    result = set()
    for action, payload in conn.execute(
        sa.select(a.action, a.payload)
        .where(a.project == project, a.action.in_(CHANGES))
        .order_by(a.id)
    ):
        (result.add if action == "request" else result.discard)(payload["name"])
    return result


def trail(conn, audit, project, key):
    a = audit.c
    return conn.execute(
        sa.select(audit)
        .where(
            a.project == project,
            a.payload["name"].as_string() == key,
            a.action.in_(
                (*CHANGES, "resolve", "review_start", "review_seed", "transfer")
            ),
        )
        .order_by(a.id.desc())
    ).all()


def notice(rows, user):
    for r in rows:
        if r.action not in CHANGES or r.action == "request":
            continue
        if user not in r.payload.get("targets", []):
            return ""
        label = {
            "return": "Trả về sửa",
            "deny": "Từ chối mở khóa",
            "recall": "Đã thu hồi",
        }.get(r.action, "Mở lại để sửa")
        return label + (": " + r.payload["reason"] if r.payload["reason"] else "")
    return ""


def review_data(data):
    return dict(data, seconds=0, pause=0, scanned=False, reason="", revealed=False)


def permissions(rows, job, user, blind, left, right):
    admin = user == "admin"
    done1, done2 = bool(left and left.final), bool(right and right.final)
    decision = next((r.action for r in rows if r.action in (*FORKS, "resolve")), None)
    sealed = decision == "resolve"
    last = next((r for r in rows if r.action in CHANGES), None)
    waiting = last and last.action == "request"
    # A server-created copy is not evidence the reviewer opened the task.
    seeded = right and any(
        r.action == "review_seed" and r.payload["target"] == [job.b, right.rev]
        for r in rows
    )
    started = done1 and (
        (right and not seeded)
        or any(
            r.action == "review_start" and r.payload.get("parent") == [job.a, left.rev]
            for r in rows
        )
    )
    actions = []
    if admin:
        for index, done in enumerate((done1, done2), 1):
            if done:
                actions.append(("fork" if sealed else "reopen") + str(index))
        if waiting:
            actions.append("deny")
    elif not sealed:
        if user == job.a and done1 and not blind and not started:
            actions.append("recall")
        elif user == job.b and not blind and done1 and not done2:
            actions.append("return")
        if (
            (done1 if user == job.a else done2)
            and not waiting
            and "recall" not in actions
        ):
            actions.append("request")
    return actions, last, started


def timeline(rows, revisions, job, user, admin):
    slots = {
        r.payload["previous"]: 1 if r.payload["slot"] == "a" else 2
        for r in rows
        if r.action == "transfer"
    }
    slots.update({job.a: 1, job.b: 2})
    history = [
        {
            "at": r.at,
            "actor": r.actor,
            "action": "submit" if r.final else "draft",
            "reason": "",
            "rev": r.rev,
            "step": slots.get(r.actor, 0),
        }
        for r in revisions
        if admin or r.actor == user
    ]
    history.extend(
        {
            "at": r.at,
            "actor": r.actor,
            "action": r.action,
            "reason": r.payload.get("reason", ""),
            "rev": r.payload.get("rev", 0),
            "step": r.payload.get("step", 0),
        }
        for r in rows
        if r.action not in ("review_start", "review_seed")
        and (admin or r.actor == user or user in r.payload.get("targets", []))
    )
    return sorted(history, key=lambda h: -h["at"])


def append_draft(conn, events, project, key, actor, rev, data):
    conn.execute(
        events.insert().values(
            project=project,
            key=key,
            actor=actor,
            rev=rev,
            at=time.time(),
            data=data,
            final=False,
        )
    )


def register_workflow(app, db, project, items, events, auth, jobs, audit, projects=None):
    e, j = events.c, jobs.c

    def run(key, user, req: Request, change=None):
        with db.begin() as conn:
            if projects is not None:
                pid, pmeta, pitems = projects.resolve(
                    conn, req.headers.get("x-project") or req.query_params.get("project")
                )
            else:
                pid, pmeta, pitems = project, {"workflow": "two_step"}, items
            scope = (j.project == pid, j.key == key)
            if change:
                conn.execute(jobs.update().where(*scope).values(version=j.version))
            job = conn.execute(sa.select(jobs).where(*scope)).first()
            admin = user == "admin"
            if not job or key not in pitems or not (admin or user in (job.a, job.b)):
                raise HTTPException(403)
            blind = pitems[key]["mode"] == "independent"
            single_step = pmeta.get("workflow") == "single" or not job.b
            revisions = conn.execute(
                sa.select(events)
                .where(e.project == pid, e.key == key, current(events))
                .order_by(e.at.desc(), e.rev.desc())
            ).all()
            latest = {r.actor: r for r in revisions}
            left, right = latest.get(job.a), latest.get(job.b) if job.b else None
            done1 = left and left.final
            if not admin and not blind and not single_step and user == job.b and not done1:
                raise HTTPException(403)
            rows = trail(conn, audit, pid, key)
            actions, last, started = permissions(rows, job, user, blind, left, right)
            waiting = last and last.action == "request"
            token = hashlib.sha256(
                repr(
                    (
                        pid,
                        key,
                        user,
                        job.version,
                        left.rev if left else 0,
                        right.rev if right else 0,
                        rows[0].id if rows else 0,
                    )
                ).encode()
            ).hexdigest()
            if not change:
                revisions = conn.execute(
                    sa.select(e.actor, e.final, e.at, e.rev).where(
                        e.project == pid, e.key == key
                    )
                ).all()
                history = timeline(rows, revisions, job, user, admin)
                return {
                    "actions": actions,
                    "token": token,
                    "history": history,
                    "notice": "Đang chờ quản trị viên xử lý"
                    if waiting and (admin or last.actor == user)
                    else notice(rows, user),
                }
            if change.token != token:
                raise HTTPException(409, "Bài đã thay đổi. Hãy tải lại.")
            action, reason = change.action, change.reason.strip()
            if action not in actions:
                raise HTTPException(403, "Thao tác không còn khả dụng")
            if not reason and action != "recall":
                raise HTTPException(422, "Cần ghi lý do")
            step = (
                last.payload["step"]
                if action == "deny"
                else 2
                if action.endswith("2") or (action == "request" and user == job.b)
                else 1
            )
            source = left if step == 1 else right
            targets = [source.actor]
            if action not in ("request", "deny"):
                append_draft(
                    conn,
                    events,
                    pid,
                    key,
                    source.actor,
                    source.rev + 1,
                    dict(source.data, scanned=False),
                )
                if step == 1 and not blind and not single_step and (right or started):
                    # Fence even a reviewer who opened revision zero without saving.
                    append_draft(
                        conn,
                        events,
                        pid,
                        key,
                        job.b,
                        right.rev + 1 if right else 1,
                        review_data(left.data),
                    )
                conn.execute(jobs.update().where(*scope).values(version=j.version + 1))
            conn.execute(
                audit.insert().values(
                    project=pid,
                    at=time.time(),
                    actor=user,
                    action=action,
                    payload={
                        "name": key,
                        "reason": reason,
                        "step": step,
                        "rev": source.rev,
                        "targets": targets,
                        "parents": [
                            left.rev if left else None,
                            right.rev if right else None,
                        ],
                    },
                )
            )
            return True

    @app.get("/api/workflow/{key}")
    def workflow(key: str, req: Request, u=auth):
        return run(key, u, req)

    @app.post("/api/workflow/{key}")
    def transition(key: str, body: Change, req: Request, u=auth):
        return run(key, u, req, body)
