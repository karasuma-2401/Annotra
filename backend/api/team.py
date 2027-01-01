import hashlib
import os
import re
import secrets
import threading
import time
from collections import deque
from typing import Literal

import sqlalchemy as sa
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, SecretStr

from backend.services.workflow import current, pending

meta = sa.MetaData()
accounts = sa.Table(
    "studio_member",
    meta,
    sa.Column("name", sa.String, primary_key=True),
    sa.Column("role", sa.String, nullable=False),
    sa.Column("password", sa.String),
    sa.Column("invite", sa.String),
    sa.Column("expiry", sa.Float),
    sa.Column("active", sa.Boolean, nullable=False),
)
sessions = sa.Table(
    "studio_session",
    meta,
    sa.Column("digest", sa.String, primary_key=True),
    sa.Column("name", sa.String, nullable=False),
    sa.Column("expiry", sa.Float),
)
jobs = sa.Table(
    "studio_job",
    meta,
    sa.Column("project", sa.String, primary_key=True),
    sa.Column("key", sa.String, primary_key=True),
    sa.Column("a", sa.String),
    sa.Column("b", sa.String),
    sa.Column("version", sa.Integer),
    sa.Column("started", sa.Boolean),
)
audit = sa.Table(
    "studio_action",
    meta,
    sa.Column("id", sa.Integer, primary_key=True),
    sa.Column("at", sa.Float),
    sa.Column("project", sa.String),
    sa.Column("actor", sa.String),
    sa.Column("action", sa.String),
    sa.Column("payload", sa.JSON),
)
ph = PasswordHasher(time_cost=3, memory_cost=32768, parallelism=1)
dummy = ph.hash(secrets.token_urlsafe())
limits = {}
guard = threading.Lock()


def hashed(value):
    return hashlib.sha256(value.encode()).hexdigest()


class Login(BaseModel):
    name: str = Field(pattern=r"^[a-zA-Z0-9_.-]{2,32}$")
    password: SecretStr = Field(min_length=1, max_length=128)
    invite: SecretStr | None = Field(default=None, max_length=128)


class Member(BaseModel):
    name: str = Field(pattern=r"^[a-zA-Z0-9_.-]{2,32}$")
    role: Literal["annotator", "reviewer", "both"]


class MemberRoleUpdate(BaseModel):
    role: Literal["annotator", "reviewer", "both"]


class Batch(BaseModel):
    keys: dict[str, int] = Field(min_length=1, max_length=5500)
    a: str
    b: str = ""


class UnassignBatch(BaseModel):
    keys: dict[str, int] = Field(min_length=1, max_length=5500)


def register(app, db, project, items, events, public_host=None, projects=None):
    allowed_origins = {"https://" + public_host} if public_host else set()
    frontend = os.getenv("STUDIO_FRONTEND_ORIGIN")
    if public_host and frontend:
        if not re.fullmatch(r"https://[a-z0-9-]+[.]vercel[.]app", frontend):
            raise ValueError("Expected exact Vercel production origin")
        allowed_origins.add(frontend)
        # Both verified domains serve the same project during the rebrand.
        domains = {
            "https://annotra-studio.vercel.app",
            "https://rescuepair-studio.vercel.app",
        }
        if frontend in domains:
            allowed_origins.update(domains)

    meta.create_all(db)
    j = jobs.c
    m = accounts.c

    def resolve(conn, req: Request | None = None):
        if projects is not None:
            requested = (
                (req.headers.get("x-project") or req.query_params.get("project"))
                if req is not None
                else None
            )
            return projects.resolve(conn, requested)
        return (
            project,
            {"id": project, "workflow": "two_step", "is_legacy": True, "schema": None},
            items,
        )

    def log_for(conn, pid, action, payload):
        conn.execute(
            audit.insert().values(
                at=time.time(),
                project=pid,
                actor="admin",
                action=action,
                payload=payload,
            )
        )

    def log(conn, action, payload, pid=None):
        log_for(conn, pid or project, action, payload)

    @app.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        if request.url.path not in ("/api/login", "/api/members"):
            return JSONResponse({"detail": "Kiểm tra dữ liệu của thao tác này."}, 422)
        return JSONResponse(
            {
                "detail": "Kiểm tra dữ liệu nhập, tên 2–32 ký tự và mật khẩu 1–128 ký tự."
            },
            422,
        )

    @app.middleware("http")
    async def protect(req: Request, call_next):
        if public_host:
            if req.url.scheme != "https":
                return JSONResponse({"detail": "HTTPS required"}, 403)
            if (
                req.method not in ("GET", "HEAD")
                and req.headers.get("origin") not in allowed_origins
            ):
                return JSONResponse({"detail": "Invalid origin"}, 403)
        auth_header = req.headers.get("authorization", "")
        is_bearer_pat = auth_header.startswith("Bearer atr_")
        if (
            not is_bearer_pat
            and req.method not in ("GET", "HEAD")
            and (
                req.headers.get("x-studio") != "1"
                or req.headers.get("sec-fetch-site", "same-origin") != "same-origin"
            )
        ):
            return JSONResponse({"detail": "Nguồn yêu cầu không hợp lệ"}, 403)
        response = await call_next(req)
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
            "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"
        )
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    def identify(req: Request):
        auth_header = req.headers.get("authorization", "")
        if auth_header.startswith("Bearer atr_") and projects is not None:
            raw_pat = auth_header[7:].strip()
            with db.connect() as conn:
                resolved = projects.resolve_api_token(conn, raw_pat)
                if not resolved:
                    return None
                owner, scope = resolved
                row = conn.execute(
                    sa.select(m.name, m.role).where(m.name == owner, m.active)
                ).first()
                if not row:
                    return None
                req.state.pat_scope = scope
                return row
        token = hashed(req.cookies.get("rp_session", ""))
        with db.connect() as conn:
            return conn.execute(
                sa.select(m.name, m.role)
                .join_from(accounts, sessions, m.name == sessions.c.name)
                .where(
                    sessions.c.digest == token,
                    sessions.c.expiry > time.time(),
                    m.active,
                )
            ).first()

    def user(req: Request):
        who = identify(req)
        if not who:
            raise HTTPException(401, "Phiên đã hết hạn")
        pat_scope = getattr(req.state, "pat_scope", None)
        if pat_scope == "read_only" and req.method not in ("GET", "HEAD"):
            raise HTTPException(
                403, "API Token chỉ có quyền đọc (read_only), không thể ghi dữ liệu."
            )
        if req.headers.get("x-member", who.name) != who.name:
            raise HTTPException(403, "Tài khoản đã đổi, hãy tải lại")
        return who.name

    auth = Depends(user)

    def admin(name=auth):
        if name != "admin":
            raise HTTPException(403, "Chỉ quản trị viên")

    manager = Depends(admin)

    demo_enabled = os.getenv("STUDIO_DEMO") == "1" and not public_host
    selfhost_setup = os.getenv("STUDIO_SELFHOST") == "1" and not public_host

    @app.get("/api/session")
    def session(req: Request):
        who = identify(req)
        with db.connect() as conn:
            setup = (
                not conn.scalar(sa.select(m.name).where(m.name == "admin"))
                and (
                    req.client.host in ("127.0.0.1", "::1", "testclient")
                    or selfhost_setup
                )
                and not public_host
                and (db.dialect.name == "sqlite" or selfhost_setup)
            )
        return {
            "setup": setup,
            "demo": demo_enabled,
            "user": dict(who._mapping) if who else None,
        }

    if demo_enabled:

        @app.post("/api/demo-login")
        def demo_login(req: Request, response: Response):
            now = time.time()
            throttle(req.client.host, "demo", now)
            with db.begin() as conn:
                row = conn.execute(
                    sa.select(accounts).where(m.name == "demo", m.active)
                ).first()
                if not row:
                    raise HTTPException(404, "Tài khoản demo chưa được khởi tạo")
                token = secrets.token_urlsafe(32)
                conn.execute(sessions.delete().where(sessions.c.expiry < now))
                conn.execute(
                    sessions.insert().values(
                        digest=hashed(token), name="demo", expiry=now + 28800
                    )
                )
            response.set_cookie(
                "rp_session",
                token,
                httponly=True,
                secure=req.url.scheme == "https",
                samesite="strict",
                max_age=28800,
            )
            return True

    @app.post("/api/login")
    def login(body: Login, req: Request, response: Response):
        now = time.time()
        name = body.name.lower()
        throttle(req.client.host, name, now)

        pwd = body.password.get_secret_value()
        with db.begin() as conn:
            row = conn.execute(
                sa.select(accounts).where(m.name == name).with_for_update()
            ).first()
            if (
                name == "admin"
                and not row
                and not body.invite
                and (
                    req.client.host in ("127.0.0.1", "::1", "testclient")
                    or selfhost_setup
                )
                and not public_host
                and (db.dialect.name == "sqlite" or selfhost_setup)
            ):
                try:
                    conn.execute(
                        accounts.insert().values(
                            name=name, password=ph.hash(pwd), role="admin", active=True
                        )
                    )
                except sa.exc.IntegrityError:
                    raise HTTPException(409, "Đã khởi tạo")
            elif body.invite:
                if (
                    not row
                    or not row.active
                    or not row.invite
                    or row.expiry <= now
                    or not secrets.compare_digest(
                        row.invite, hashed(body.invite.get_secret_value())
                    )
                ):
                    raise HTTPException(401, "Mã không hợp lệ hoặc hết hạn")
                if not conn.execute(
                    accounts.update()
                    .where(m.name == name, m.invite == row.invite, m.active)
                    .values(password=ph.hash(pwd), invite=None)
                ).rowcount:
                    raise HTTPException(409, "Mã đã dùng")
            else:
                try:
                    ph.verify(row.password if row and row.password else dummy, pwd)
                except VerifyMismatchError:
                    raise HTTPException(401, "Tên hoặc mật khẩu không đúng")
                if not row or not row.active:
                    raise HTTPException(401, "Tài khoản đã khóa")
            token = secrets.token_urlsafe(32)
            conn.execute(sessions.delete().where(sessions.c.expiry < now))
            conn.execute(
                sessions.insert().values(
                    digest=hashed(token), name=name, expiry=now + 28800
                )
            )
        response.set_cookie(
            "rp_session",
            token,
            httponly=True,
            secure=req.url.scheme == "https",
            samesite="strict",
            max_age=28800,
        )
        return True

    def throttle(address, name, now):
        with guard:
            if len(limits) > 256:
                for expired in [
                    k for k, q in limits.items() if not q or q[-1] < now - 60
                ]:
                    del limits[expired]
            for k, n in [(address, 100), (address + ":" + name, 10)]:
                q = limits.setdefault(k, deque())
                while q and q[0] < now - 60:
                    q.popleft()
                if len(q) >= n:
                    raise HTTPException(429, "Thử lại sau một phút")
                q.append(now)

    @app.post("/api/logout")
    def logout(req: Request, response: Response):
        with db.begin() as conn:
            conn.execute(
                sessions.delete().where(
                    sessions.c.digest == hashed(req.cookies.get("rp_session", ""))
                )
            )
        response.delete_cookie("rp_session")
        return True

    @app.post("/api/members")
    def invite(body: Member, _=manager):
        name = body.name.lower()
        if name == "admin":
            raise HTTPException(409, "Tên dành cho quản trị")
        code = secrets.token_urlsafe(18)
        with db.begin() as conn:
            row = conn.execute(
                sa.select(accounts).where(m.name == name).with_for_update()
            ).first()
            if row and not row.active:
                raise HTTPException(409, "Hãy mở khóa tài khoản trước khi cấp lại mã")
            if row and row.password:
                raise HTTPException(409, "Tên đã tồn tại")
            values = {"invite": hashed(code), "expiry": time.time() + 86400}
            if row:
                if (
                    row.role != body.role
                    or not conn.execute(
                        accounts.update()
                        .where(m.name == name, m.password.is_(None))
                        .values(**values)
                    ).rowcount
                ):
                    raise HTTPException(409, "Kiểm tra vai trò đã mời")
            else:
                conn.execute(
                    accounts.insert().values(
                        name=name, role=body.role, active=True, **values
                    )
                )
            log(conn, "invite", {"name": name, "role": body.role})
        return {"name": name, "code": code}

    @app.post("/api/members/{name}/toggle")
    def toggle(name: str, _=manager):
        if name == "admin":
            raise HTTPException(403)
        with db.begin() as conn:
            if not conn.execute(
                accounts.update().where(m.name == name).values(active=~m.active)
            ).rowcount:
                raise HTTPException(404)
            conn.execute(sessions.delete().where(sessions.c.name == name))
            log(conn, "toggle", {"name": name})
        return True

    @app.patch("/api/members/{name}")
    def update_member_role(name: str, body: MemberRoleUpdate, _=manager):
        target = name.lower()
        if target == "admin":
            raise HTTPException(403, "Không thể đổi vai trò tài khoản quản trị")
        with db.begin() as conn:
            if not conn.execute(
                accounts.update()
                .where(m.name == target)
                .values(role=body.role)
            ).rowcount:
                raise HTTPException(404, "Không tìm thấy thành viên")
            log(conn, "member_role", {"name": target, "role": body.role})
        return {"name": target, "role": body.role}

    @app.delete("/api/members/{name}")
    def delete_member(name: str, _=manager):
        target = name.lower()
        if target == "admin":
            raise HTTPException(403, "Không thể xóa tài khoản quản trị")
        with db.begin() as conn:
            row = conn.execute(
                sa.select(m.name).where(m.name == target)
            ).first()
            if not row:
                raise HTTPException(404, "Không tìm thấy thành viên")
            has_jobs = conn.scalar(
                sa.select(sa.func.count())
                .select_from(jobs)
                .where(sa.or_(j.a == target, j.b == target))
            )
            has_revs = conn.scalar(
                sa.select(sa.func.count())
                .select_from(events)
                .where(events.c.actor == target)
            )
            if has_jobs or has_revs:
                raise HTTPException(
                    409,
                    "Thành viên đang có phân công hoặc lịch sử bài làm. Hãy hủy phân công trước hoặc dùng Khóa tài khoản để giữ dữ liệu.",
                )
            conn.execute(sessions.delete().where(sessions.c.name == target))
            conn.execute(accounts.delete().where(m.name == target))
            log(conn, "member_delete", {"name": target})
        return True

    @app.get("/api/team")
    def dashboard(req: Request, _=manager):
        with db.connect() as conn:
            pid, pmeta, pitems = resolve(conn, req)
            members = (
                conn.execute(
                    sa.select(
                        m.name,
                        m.role,
                        m.active,
                        m.password.is_not(None).label("joined"),
                    )
                    .where(m.name != "admin")
                    .order_by(m.name)
                )
                .mappings()
                .all()
            )
            records = {
                r.key: r for r in conn.execute(sa.select(jobs).where(j.project == pid))
            }
            requests = pending(conn, audit, pid)
            done = {
                (r.key, r.actor)
                for r in conn.execute(
                    sa.select(events.c.key, events.c.actor).where(
                        events.c.project == pid, events.c.final, current(events)
                    )
                )
            }
            rows = []
            for k, it in pitems.items():
                r = records.get(k)
                rows.append(
                    {
                        "id": k,
                        "mode": it["mode"],
                        "a": r.a if r else "",
                        "b": r.b if r else "",
                        "version": r.version if r else 0,
                        "started": bool(r and r.started),
                        "requested": k in requests,
                        "finished": [x for x in (r.a, r.b) if x and (k, x) in done]
                        if r
                        else [],
                    }
                )
            return {
                "project": pid,
                "workflow": pmeta.get("workflow", "two_step"),
                "members": [dict(v) for v in members],
                "rows": rows,
            }

    @app.post("/api/assign")
    def assign(batch: Batch, req: Request, _=manager):
        try:
            with db.begin() as conn:
                pid, pmeta, pitems = resolve(conn, req)
                single_step = pmeta.get("workflow") == "single"
                if (
                    not batch.keys
                    or not batch.keys.keys() <= pitems.keys()
                    or not batch.a
                    or (not single_step and (not batch.b or batch.a == batch.b))
                ):
                    raise HTTPException(
                        422,
                        "Cần chọn mẫu và người gán"
                        if single_step
                        else "Cần chọn mẫu và hai người khác nhau",
                    )
                roles = dict(
                    conn.execute(
                        sa.select(m.name, m.role).where(
                            m.active, m.password.is_not(None)
                        )
                    ).all()
                )
                if roles.get(batch.a) not in ("annotator", "both"):
                    raise HTTPException(422, "Người thứ nhất phải có quyền gán")
                target_b = "" if single_step else batch.b
                for key, version in sorted(batch.keys.items()):
                    if not single_step:
                        need = (
                            "annotator"
                            if pitems[key]["mode"] == "independent"
                            else "reviewer"
                        )
                        if roles.get(target_b) not in (need, "both"):
                            raise HTTPException(422, "Sai vai trò người thứ hai")
                    values = {
                        "a": batch.a,
                        "b": target_b,
                        "version": version + 1,
                        "started": False,
                    }
                    if not version:
                        conn.execute(
                            jobs.insert().values(project=pid, key=key, **values)
                        )
                    elif not conn.execute(
                        jobs.update()
                        .where(
                            j.project == pid,
                            j.key == key,
                            j.version == version,
                            ~j.started,
                        )
                        .values(**values)
                    ).rowcount:
                        raise HTTPException(
                            409, "Có mẫu đã bắt đầu hoặc vừa được giao lại"
                        )
                log_for(conn, pid, "assign", batch.model_dump())
        except sa.exc.IntegrityError:
            raise HTTPException(409, "Phân công đã thay đổi")
        return True

    @app.post("/api/unassign")
    def unassign(batch: UnassignBatch, req: Request, _=manager):
        with db.begin() as conn:
            pid, _, pitems = resolve(conn, req)
            if not batch.keys or not batch.keys.keys() <= pitems.keys():
                raise HTTPException(422, "Danh sách mẫu cần hủy giao không hợp lệ")
            removed = 0
            for key, version in sorted(batch.keys.items()):
                if version <= 0:
                    continue
                res = conn.execute(
                    jobs.delete().where(
                        j.project == pid,
                        j.key == key,
                        j.version == version,
                        ~j.started,
                    )
                )
                if not res.rowcount:
                    raise HTTPException(
                        409,
                        "Một số mẫu đã bắt đầu làm hoặc phân công vừa thay đổi, hãy làm mới.",
                    )
                removed += 1
            if removed == 0:
                raise HTTPException(422, "Không có mẫu nào đang được giao để hủy")
            log_for(conn, pid, "unassign", {"keys": list(batch.keys)})
        return {"unassigned": removed}

    from backend.api.operations import register_ops

    register_ops(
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
        projects=projects,
    )
    if projects is not None:
        from backend.api.projects import register_projects

        register_projects(
            app, db, projects, auth, manager, jobs, events, audit, log_for
        )
    return auth
