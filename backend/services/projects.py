"""Multi-project workspace registry, dynamic sample storage, and web dataset uploads."""

from __future__ import annotations

import io
import re
import secrets
import time
import zipfile
from pathlib import Path
from typing import Any

import sqlalchemy as sa
from fastapi import HTTPException

from backend.domain.schema import (
    TEMPLATES,
    legacy_project_schema,
    slugify_sample_id,
    validate_schema,
)
from backend.infrastructure.storage import LIMIT

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
MAX_UPLOAD_FILES = 500
MAX_ZIP_BYTES = 128 * 1024 * 1024

meta = sa.MetaData()
projects_table = sa.Table(
    "studio_project",
    meta,
    sa.Column("id", sa.String, primary_key=True),
    sa.Column("name", sa.String, nullable=False),
    sa.Column("description", sa.String, nullable=False, default=""),
    sa.Column("template", sa.String, nullable=False),
    sa.Column("workflow", sa.String, nullable=False),
    sa.Column("schema", sa.JSON, nullable=False),
    sa.Column("created_at", sa.Float, nullable=False),
    sa.Column("is_legacy", sa.Boolean, nullable=False, default=False),
)
samples_table = sa.Table(
    "studio_sample",
    meta,
    sa.Column("project", sa.String, primary_key=True),
    sa.Column("key", sa.String, primary_key=True),
    sa.Column("position", sa.Integer, nullable=False),
    sa.Column("data", sa.JSON, nullable=False),
)


def detect_pair_side(filename: str) -> tuple[str, str] | None:
    """Detect (pair_stem, side) from common before/after naming conventions."""
    pure = filename.replace("\\", "/").strip("/")
    parts = [p for p in pure.split("/") if p]
    if not parts:
        return None
    leaf = parts[-1]
    stem = Path(leaf).stem
    # 1. Folder convention: before/foo.png or after/foo.png
    for folder in parts[:-1]:
        low = folder.lower()
        if low in ("before", "pre", "t0", "src", "source", "00_before"):
            return slugify_sample_id(stem), "before"
        if low in ("after", "post", "t1", "dst", "target", "01_after"):
            return slugify_sample_id(stem), "after"
    # 2. RescuePair CVAT convention: 0000__00_before__<hash>.png
    m_cvat = re.match(r"^(\d+)__(00_before|01_after)__(.+)$", stem, re.IGNORECASE)
    if m_cvat:
        side = "before" if "before" in m_cvat.group(2).lower() else "after"
        return slugify_sample_id(f"P{int(m_cvat.group(1)) + 1:04d}"), side
    # 3. Suffix convention: foo_before, foo-after, foo.before
    m_suf = re.match(r"^(.+?)[._-](before|after|pre|post)$", stem, re.IGNORECASE)
    if m_suf:
        tag = m_suf.group(2).lower()
        side = "before" if tag in ("before", "pre") else "after"
        return slugify_sample_id(m_suf.group(1)), side
    # 4. Prefix convention: before_foo, after-foo
    m_pre = re.match(r"^(before|after|pre|post)[._-](.+)$", stem, re.IGNORECASE)
    if m_pre:
        tag = m_pre.group(1).lower()
        side = "before" if tag in ("before", "pre") else "after"
        return slugify_sample_id(m_pre.group(2)), side
    return None


def extract_uploaded_images(
    uploads: list[tuple[str, bytes]],
) -> tuple[list[tuple[str, bytes]], list[str]]:
    """Expand uploaded raw images and .zip archives safely."""
    extracted: list[tuple[str, bytes]] = []
    skipped: list[str] = []
    for filename, content in uploads:
        clean_name = (filename or "").replace("\\", "/")
        ext = Path(clean_name).suffix.lower()
        if ext == ".zip":
            if len(content) > MAX_ZIP_BYTES:
                skipped.append(f"{clean_name} (ZIP > 128 MB)")
                continue
            try:
                with zipfile.ZipFile(io.BytesIO(content)) as zf:
                    for info in zf.infolist():
                        if info.is_dir():
                            continue
                        member = info.filename.replace("\\", "/")
                        if "__MACOSX" in member or Path(member).name.startswith("."):
                            continue
                        if Path(member).suffix.lower() not in IMAGE_EXTS:
                            continue
                        if info.file_size > LIMIT:
                            skipped.append(f"{member} (> 32 MB)")
                            continue
                        if len(extracted) >= MAX_UPLOAD_FILES:
                            skipped.append(f"{member} (vượt quá {MAX_UPLOAD_FILES} ảnh/lần)")
                            continue
                        extracted.append((member, zf.read(info)))
            except zipfile.BadZipFile:
                skipped.append(f"{clean_name} (ZIP lỗi)")
        elif ext in IMAGE_EXTS:
            if len(content) > LIMIT:
                skipped.append(f"{clean_name} (> 32 MB)")
                continue
            if len(extracted) >= MAX_UPLOAD_FILES:
                skipped.append(f"{clean_name} (vượt quá {MAX_UPLOAD_FILES} ảnh/lần)")
                continue
            extracted.append((clean_name, content))
        else:
            skipped.append(f"{clean_name} (định dạng không hỗ trợ)")
    return extracted, skipped


class ProjectManager:
    """Resolves legacy default manifest project alongside DB-backed dynamic projects."""

    def __init__(self, db, default_id: str, default_items: dict[str, dict[str, Any]], store):
        self.db = db
        self.default_id = default_id
        self.default_items = default_items
        self.store = store
        meta.create_all(db)
        self._ensure_default_record()

    def _ensure_default_record(self):
        has_legacy_items = bool(self.default_items)
        first_item = next(iter(self.default_items.values()), None)
        if has_legacy_items:
            ontology = first_item.get("ontology", "v2.1") if first_item else "v2.1"
            has_real = bool(first_item and "real" in first_item.get("images", {}))
            batch_name = (
                first_item.get("batch")
                if first_item and first_item.get("batch")
                else "RescuePair (Default)"
            )
            schema = legacy_project_schema(ontology, has_real)
            tpl = "rescuepair_audit"
            wf = "two_step"
            desc = "Default manifest project"
        else:
            tpl = "object_detection"
            wf = "single"
            batch_name = "Starter Workspace"
            desc = "Upload images or ZIP files to start annotating."
            schema = dict(TEMPLATES["object_detection"]["schema"])
        p = projects_table.c
        with self.db.begin() as conn:
            exists = conn.scalar(sa.select(p.id).where(p.id == self.default_id))
            if not exists:
                conn.execute(
                    projects_table.insert().values(
                        id=self.default_id,
                        name=batch_name,
                        description=desc,
                        template=tpl,
                        workflow=wf,
                        schema=schema,
                        created_at=time.time(),
                        is_legacy=has_legacy_items,
                    )
                )

    def resolve(self, conn, project_id: str | None) -> tuple[str, dict[str, Any], dict[str, dict[str, Any]]]:
        pid = (project_id or "").strip() or self.default_id
        p = projects_table.c
        row = conn.execute(sa.select(projects_table).where(p.id == pid)).mappings().first()
        if not row:
            if pid == self.default_id:
                self._ensure_default_record()
                row = conn.execute(sa.select(projects_table).where(p.id == pid)).mappings().first()
            else:
                raise HTTPException(404, "Không tìm thấy dự án")
        meta_dict = dict(row)
        if pid == self.default_id and meta_dict.get("is_legacy"):
            return pid, meta_dict, self.default_items
        s = samples_table.c
        sample_rows = conn.execute(
            sa.select(s.key, s.data).where(s.project == pid).order_by(s.position, s.key)
        ).all()
        items = {r.key: dict(r.data) for r in sample_rows}
        return pid, meta_dict, items

    def list_projects(self, conn, user: str, jobs_table, events_table, current_fn) -> list[dict[str, Any]]:
        p = projects_table.c
        s = samples_table.c
        j = jobs_table.c
        e = events_table.c

        rows = conn.execute(
            sa.select(projects_table).order_by(p.is_legacy.desc(), p.created_at.desc())
        ).mappings().all()

        # Precompute sample counts for DB-backed projects
        db_counts = dict(
            conn.execute(
                sa.select(s.project, sa.func.count()).group_by(s.project)
            ).all()
        )
        # Precompute job counts per project
        assigned_counts = dict(
            conn.execute(
                sa.select(j.project, sa.func.count()).group_by(j.project)
            ).all()
        )
        # User's assigned project set
        user_projects = (
            None
            if user == "admin"
            else set(
                conn.scalars(
                    sa.select(j.project).where(sa.or_(j.a == user, j.b == user)).distinct()
                ).all()
            )
        )
        done_pairs = conn.execute(
            sa.select(e.project, e.key, e.actor).where(e.final, current_fn(events_table))
        ).all()
        done_by_proj: dict[str, dict[str, set[str]]] = {}
        for proj_id, key, actor in done_pairs:
            done_by_proj.setdefault(proj_id, {}).setdefault(key, set()).add(actor)

        result = []
        for r in rows:
            pid = r["id"]
            if user_projects is not None and pid != self.default_id and pid not in user_projects:
                continue
            total = (
                len(self.default_items)
                if r["is_legacy"]
                else int(db_counts.get(pid, 0))
            )
            needed = 1 if r["workflow"] == "single" else 2
            done_map = done_by_proj.get(pid, {})
            completed = sum(1 for actors in done_map.values() if len(actors) >= needed)
            result.append(
                {
                    "id": pid,
                    "name": r["name"],
                    "description": r["description"],
                    "template": r["template"],
                    "workflow": r["workflow"],
                    "schema": r["schema"],
                    "created_at": r["created_at"],
                    "is_legacy": bool(r["is_legacy"]),
                    "is_default": pid == self.default_id,
                    "sample_count": total,
                    "assigned_count": int(assigned_counts.get(pid, 0)),
                    "completed_count": completed,
                }
            )
        return result

    def create_project(
        self,
        conn,
        *,
        name: str,
        description: str,
        template: str,
        workflow: str,
        schema_override: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if template not in TEMPLATES:
            raise HTTPException(422, "Template không hợp lệ")
        if workflow not in ("single", "two_step", "consensus"):
            raise HTTPException(422, "Quy trình làm việc không hợp lệ")
        clean_name = name.strip()
        if not 2 <= len(clean_name) <= 80:
            raise HTTPException(422, "Tên dự án cần dài 2–80 ký tự")

        raw_schema = dict(TEMPLATES[template]["schema"])
        if schema_override:
            raw_schema.update(schema_override)
            raw_schema["template"] = template
        try:
            validated = validate_schema(raw_schema)
        except Exception as exc:
            raise HTTPException(422, f"Cấu hình schema chưa hợp lệ: {exc}") from None

        slug = re.sub(r"[^a-z0-9]+", "-", clean_name.lower()).strip("-")[:24] or "proj"
        pid = f"{slug}-{secrets.token_hex(4)}"
        now = time.time()
        conn.execute(
            projects_table.insert().values(
                id=pid,
                name=clean_name,
                description=description.strip()[:500],
                template=template,
                workflow=workflow,
                schema=validated,
                created_at=now,
                is_legacy=False,
            )
        )
        return {
            "id": pid,
            "name": clean_name,
            "description": description.strip()[:500],
            "template": template,
            "workflow": workflow,
            "schema": validated,
            "created_at": now,
            "is_legacy": False,
            "is_default": False,
            "sample_count": 0,
            "assigned_count": 0,
            "completed_count": 0,
        }

    def update_project(
        self,
        conn,
        project_id: str,
        *,
        name: str | None = None,
        description: str | None = None,
        workflow: str | None = None,
        schema: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        p = projects_table.c
        row = conn.execute(sa.select(projects_table).where(p.id == project_id)).mappings().first()
        if not row:
            raise HTTPException(404, "Không tìm thấy dự án")
        updates: dict[str, Any] = {}
        if name is not None:
            clean = name.strip()
            if not 2 <= len(clean) <= 80:
                raise HTTPException(422, "Tên dự án cần dài 2–80 ký tự")
            updates["name"] = clean
        if description is not None:
            updates["description"] = description.strip()[:500]
        if workflow is not None:
            if row["is_legacy"]:
                raise HTTPException(409, "Không đổi quy trình của dự án manifest mặc định")
            if workflow not in ("single", "two_step", "consensus"):
                raise HTTPException(422, "Quy trình không hợp lệ")
            updates["workflow"] = workflow
        if schema is not None:
            if row["is_legacy"]:
                raise HTTPException(409, "Không sửa schema của dự án manifest mặc định")
            try:
                updates["schema"] = validate_schema(schema)
            except Exception as exc:
                raise HTTPException(422, f"Schema chưa hợp lệ: {exc}") from None
        if updates:
            conn.execute(projects_table.update().where(p.id == project_id).values(**updates))
            if "workflow" in updates and not row["is_legacy"]:
                target_mode = "independent" if updates["workflow"] == "consensus" else "blank"
                s = samples_table.c
                sample_rows = conn.execute(
                    sa.select(s.key, s.data).where(s.project == project_id)
                ).all()
                for srow in sample_rows:
                    sdata = dict(srow.data)
                    if sdata.get("mode") != "assisted" and sdata.get("mode") != target_mode:
                        sdata["mode"] = target_mode
                        conn.execute(
                            samples_table.update()
                            .where(s.project == project_id, s.key == srow.key)
                            .values(data=sdata)
                        )
        updated = conn.execute(sa.select(projects_table).where(p.id == project_id)).mappings().first()
        return dict(updated)

    def delete_project(self, conn, project_id: str, jobs_table, events_table, audit_table):
        if project_id == self.default_id:
            raise HTTPException(409, "Không thể xóa dự án mặc định")
        p = projects_table.c
        row = conn.execute(sa.select(p.id, p.is_legacy).where(p.id == project_id)).first()
        if not row:
            raise HTTPException(404, "Không tìm thấy dự án")
        if row.is_legacy:
            raise HTTPException(409, "Không thể xóa dự án mặc định")
        conn.execute(events_table.delete().where(events_table.c.project == project_id))
        conn.execute(jobs_table.delete().where(jobs_table.c.project == project_id))
        conn.execute(audit_table.delete().where(audit_table.c.project == project_id))
        conn.execute(samples_table.delete().where(samples_table.c.project == project_id))
        conn.execute(projects_table.delete().where(p.id == project_id))

    def delete_samples(
        self,
        conn,
        project_id: str,
        keys: list[str],
        jobs_table,
        events_table,
    ) -> dict[str, Any]:
        pid, proj, existing_items = self.resolve(conn, project_id)
        if proj["is_legacy"]:
            raise HTTPException(
                409,
                "Dự án manifest mặc định chỉ đọc; không thể xóa mẫu trực tiếp trên web.",
            )
        clean_keys = [k for k in dict.fromkeys(keys) if k in existing_items]
        if not clean_keys:
            raise HTTPException(404, "Không tìm thấy mẫu cần xóa")
        s = samples_table.c
        j = jobs_table.c
        e = events_table.c
        conn.execute(
            events_table.delete().where(e.project == pid, e.key.in_(clean_keys))
        )
        conn.execute(
            jobs_table.delete().where(j.project == pid, j.key.in_(clean_keys))
        )
        conn.execute(
            samples_table.delete().where(s.project == pid, s.key.in_(clean_keys))
        )
        return {"deleted": len(clean_keys), "keys": clean_keys}

    def add_uploaded_samples(
        self,
        conn,
        project_id: str,
        uploads: list[tuple[str, bytes]],
    ) -> dict[str, Any]:
        pid, proj, existing_items = self.resolve(conn, project_id)
        if proj["is_legacy"]:
            raise HTTPException(409, "Dự án manifest mặc định chỉ đọc; hãy tạo dự án mới để upload qua Web.")
        extracted, skipped = extract_uploaded_images(uploads)
        if not extracted:
            raise HTTPException(422, "Không tìm thấy ảnh hợp lệ (PNG, JPEG, WEBP hoặc ZIP).")

        schema = proj["schema"]
        is_pair = schema.get("image_layout") == "pair"
        mode = "independent" if proj["workflow"] == "consensus" else "blank"
        existing_keys = set(existing_items)
        s = samples_table.c
        max_pos = conn.scalar(
            sa.select(sa.func.max(s.position)).where(s.project == pid)
        )
        pos = (max_pos if max_pos is not None else -1) + 1

        added: list[str] = []
        unpaired: list[str] = []

        def unique_key(base_name: str) -> str:
            cand = slugify_sample_id(base_name)
            if cand not in existing_keys:
                existing_keys.add(cand)
                return cand
            n = 2
            while f"{cand}-{n}" in existing_keys:
                n += 1
            final = f"{cand}-{n}"
            existing_keys.add(final)
            return final

        if not is_pair:
            for filename, raw in extracted:
                try:
                    sha, size = self.store.put_image(raw)
                except ValueError as exc:
                    skipped.append(f"{filename} ({exc})")
                    continue
                key = unique_key(Path(filename).stem)
                sample = {
                    "id": key,
                    "first": "A1" if pos % 2 == 0 else "A2",
                    "mode": mode,
                    "ontology": "dynamic",
                    "images": {
                        "real": {"sha256": sha, "size": size, "filename": Path(filename).name}
                    },
                    "proposals": [],
                    "instruction": "",
                }
                conn.execute(
                    samples_table.insert().values(
                        project=pid, key=key, position=pos, data=sample
                    )
                )
                pos += 1
                added.append(key)
        else:
            grouped: dict[str, dict[str, tuple[str, bytes]]] = {}
            for filename, raw in extracted:
                detected = detect_pair_side(filename)
                if not detected:
                    unpaired.append(filename)
                    continue
                stem, side = detected
                grouped.setdefault(stem, {})[side] = (filename, raw)

            for stem, sides in sorted(grouped.items()):
                if "before" not in sides or "after" not in sides:
                    for fname, _ in sides.values():
                        unpaired.append(fname)
                    continue
                images: dict[str, Any] = {}
                failed = False
                for side in ("before", "after"):
                    fname, raw = sides[side]
                    try:
                        sha, size = self.store.put_image(raw)
                    except ValueError as exc:
                        skipped.append(f"{fname} ({exc})")
                        failed = True
                        break
                    images[side] = {"sha256": sha, "size": size, "filename": Path(fname).name}
                if failed:
                    continue
                if images["before"]["sha256"] == images["after"]["sha256"]:
                    skipped.append(f"{stem} (ảnh Before và After giống hệt nhau)")
                    continue
                key = unique_key(stem)
                sample = {
                    "id": key,
                    "first": "A1" if pos % 2 == 0 else "A2",
                    "mode": mode,
                    "ontology": "dynamic",
                    "images": images,
                    "proposals": [],
                    "instruction": "",
                }
                conn.execute(
                    samples_table.insert().values(
                        project=pid, key=key, position=pos, data=sample
                    )
                )
                pos += 1
                added.append(key)

        return {
            "project": pid,
            "added": len(added),
            "keys": added,
            "skipped": skipped,
            "unpaired": unpaired,
            "total": len(existing_items) + len(added),
        }
