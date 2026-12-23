"""Role-scoped activity feed and read-only comparison of stored revisions."""

import sqlalchemy as sa
from fastapi import HTTPException

from backend.services.workflow import CHANGES


def returned_tasks(conn, audit, project, user):
    """One query for queue flags, independent of the number of assigned tasks."""
    a = audit.c
    latest = {}
    for action, payload in conn.execute(
        sa.select(a.action, a.payload)
        .where(
            a.project == project,
            a.action.in_(CHANGES),
            a.action.not_in(("request", "deny")),
        )
        .order_by(a.id)
    ):
        if user in payload.get("targets", []):
            latest[payload["name"]] = action
    return {
        key
        for key, action in latest.items()
        if action in ("return", "reopen1", "reopen2", "fork1", "fork2")
    }


def register_activity(
    app, db, project, items, auth, jobs, audit, events, assignment, serve_image
):
    a, j, e = audit.c, jobs.c, events.c

    @app.get("/api/inbox")
    def inbox(u=auth):
        actions = (
            ("request",)
            if u == "admin"
            else ("return", "deny", "reopen1", "reopen2", "fork1", "fork2", "review")
        )
        key = a.payload["name"].as_string()
        query = (
            sa.select(a.id, a.action, a.at, a.payload)
            .join_from(audit, jobs, sa.and_(j.project == a.project, j.key == key))
            .where(a.project == project, a.action.in_(actions))
        )
        if u != "admin":
            query = query.where(
                sa.or_(j.a == u, j.b == u), a.payload["targets"][0].as_string() == u
            )
        with db.connect() as conn:
            feed = [
                {
                    "id": r.id,
                    "action": r.action,
                    "at": r.at,
                    "reason": r.payload.get("reason", ""),
                    "step": r.payload["step"],
                    "key": r.payload["name"],
                }
                for r in conn.execute(query.order_by(a.id.desc()).limit(50))
            ]
        return {"project": project, "items": feed}

    def authorize(conn, key, u):
        if key not in items:
            raise HTTPException(404)
        if u != "admin":
            assignment(conn, key, u)
        elif not conn.scalar(
            sa.select(j.started).where(j.project == project, j.key == key)
        ):
            raise HTTPException(404)

    @app.get("/api/versions/{key}")
    def version(key: str, actor: str, rev: int, u=auth):
        if u != "admin" and actor != u:
            raise HTTPException(403)
        with db.connect() as conn:
            authorize(conn, key, u)
            data = conn.scalar(
                sa.select(e.data).where(
                    e.project == project, e.key == key, e.actor == actor, e.rev == rev
                )
            )
        if data is None:
            raise HTTPException(404)
        fields = ("id", "side", "cls", "xy", "decision")
        return {
            "sizes": {side: img["size"] for side, img in items[key]["images"].items()},
            "boxes": [{k: b[k] for k in fields} for b in data["boxes"]],
        }

    @app.get("/api/versions/{key}/image/{side}")
    def version_image(key: str, side: str, u=auth):
        with db.connect() as conn:
            authorize(conn, key, u)
        return serve_image(items[key], side)
