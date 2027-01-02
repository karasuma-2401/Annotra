"""Multi-project workspace registry, dynamic sample storage, and web dataset uploads."""

from __future__ import annotations

import hashlib
import io
import json
import re
import secrets
import time
import zipfile
from pathlib import Path
from typing import Any

import sqlalchemy as sa
from fastapi import HTTPException

from backend.domain.capabilities import capabilities_for
from backend.domain.data_engine import compute_image_quality
from backend.domain.formats import parse_predictions_payload
from backend.domain.model import classes as legacy_classes, is_rescuepair_project
from backend.domain.schema import (
    TEMPLATES,
    legacy_project_schema,
    schema_class_names,
    slugify_sample_id,
    validate_schema,
)
from backend.infrastructure.storage import LIMIT

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
MAX_UPLOAD_FILES = 600
MAX_ZIP_BYTES = 256 * 1024 * 1024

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
    sa.Column("deleted_at", sa.Float, nullable=True),
)
samples_table = sa.Table(
    "studio_sample",
    meta,
    sa.Column("project", sa.String, primary_key=True),
    sa.Column("key", sa.String, primary_key=True),
    sa.Column("position", sa.Integer, nullable=False),
    sa.Column("data", sa.JSON, nullable=False),
    sa.Column("deleted_at", sa.Float, nullable=True),
)
settings_table = sa.Table(
    "studio_setting",
    meta,
    sa.Column("key", sa.String, primary_key=True),
    sa.Column("value", sa.String, nullable=False),
)
comments_table = sa.Table(
    "studio_comment",
    meta,
    sa.Column("id", sa.String, primary_key=True),
    sa.Column("project", sa.String, nullable=False, index=True),
    sa.Column("key", sa.String, nullable=False, index=True),
    sa.Column("side", sa.String, nullable=False, default="real"),
    sa.Column("x", sa.Float, nullable=True),
    sa.Column("y", sa.Float, nullable=True),
    sa.Column("author", sa.String, nullable=False),
    sa.Column("body", sa.String, nullable=False),
    sa.Column("resolved", sa.Boolean, nullable=False, default=False),
    sa.Column("resolved_by", sa.String, nullable=False, default=""),
    sa.Column("created_at", sa.Float, nullable=False),
    sa.Column("resolved_at", sa.Float, nullable=True),
)
sample_tags_table = sa.Table(
    "studio_sample_tag",
    meta,
    sa.Column("project", sa.String, primary_key=True),
    sa.Column("key", sa.String, primary_key=True),
    sa.Column("tag", sa.String, primary_key=True),
    sa.Column("created_by", sa.String, nullable=False, default=""),
    sa.Column("created_at", sa.Float, nullable=False),
)
snapshots_table = sa.Table(
    "studio_snapshot",
    meta,
    sa.Column("id", sa.String, primary_key=True),
    sa.Column("project", sa.String, nullable=False, index=True),
    sa.Column("name", sa.String, nullable=False),
    sa.Column("notes", sa.String, nullable=False, default=""),
    sa.Column("created_by", sa.String, nullable=False),
    sa.Column("created_at", sa.Float, nullable=False),
    sa.Column("sample_count", sa.Integer, nullable=False, default=0),
    sa.Column("box_count", sa.Integer, nullable=False, default=0),
    sa.Column("split_config", sa.JSON, nullable=False),
    sa.Column("manifest", sa.JSON, nullable=False),
)
api_tokens_table = sa.Table(
    "studio_api_token",
    meta,
    sa.Column("id", sa.String, primary_key=True),
    sa.Column("owner", sa.String, nullable=False, index=True),
    sa.Column("name", sa.String, nullable=False),
    sa.Column("scope", sa.String, nullable=False, default="read_only"),
    sa.Column("prefix", sa.String, nullable=False),
    sa.Column("token_hash", sa.String, nullable=False, unique=True),
    sa.Column("created_at", sa.Float, nullable=False),
    sa.Column("last_used_at", sa.Float, nullable=True),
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


def _index_metadata_payload(raw_bytes: bytes, out: dict[str, dict[str, Any]]) -> None:
    try:
        parsed = json.loads(raw_bytes.decode("utf-8"))
    except Exception:
        return

    def register(key: str, entry: dict[str, Any]) -> None:
        clean = str(key or "").strip()
        if not clean:
            return
        out[clean] = entry
        out[clean.lower()] = entry
        out[slugify_sample_id(clean).lower()] = entry

    if isinstance(parsed, list):
        for item in parsed:
            if not isinstance(item, dict):
                continue
            k = item.get("sample_id") or item.get("pair_id") or item.get("id") or item.get("stem")
            if k:
                register(str(k), item)
        return

    if not isinstance(parsed, dict):
        return

    for list_key in ("pairs", "items", "samples"):
        if isinstance(parsed.get(list_key), list):
            for item in parsed[list_key]:
                if not isinstance(item, dict):
                    continue
                k = item.get("sample_id") or item.get("pair_id") or item.get("id") or item.get("stem")
                if k:
                    register(str(k), item)
            return

    for k, val in parsed.items():
        if isinstance(val, dict):
            register(str(k), val)


def extract_uploaded_metadata(uploads: list[tuple[str, bytes]]) -> dict[str, dict[str, Any]]:
    """Extract optional metadata.json mapping from uploaded .zip archives or standalone metadata.json."""
    meta_map: dict[str, dict[str, Any]] = {}
    for filename, content in uploads:
        clean_name = (filename or "").replace("\\", "/")
        base = Path(clean_name).name.lower()
        ext = Path(clean_name).suffix.lower()
        if base == "metadata.json":
            _index_metadata_payload(content, meta_map)
        elif ext == ".zip" and len(content) <= MAX_ZIP_BYTES:
            try:
                with zipfile.ZipFile(io.BytesIO(content)) as zf:
                    for info in zf.infolist():
                        if info.is_dir():
                            continue
                        member = info.filename.replace("\\", "/")
                        if "__MACOSX" in member or Path(member).name.startswith("."):
                            continue
                        if Path(member).name.lower() == "metadata.json" and info.file_size <= 32 * 1024 * 1024:
                            _index_metadata_payload(zf.read(info), meta_map)
            except zipfile.BadZipFile:
                continue
    return meta_map


def extract_uploaded_images(
    uploads: list[tuple[str, bytes]],
) -> tuple[list[tuple[str, bytes]], list[str]]:
    """Expand uploaded raw images and .zip archives safely."""
    extracted: list[tuple[str, bytes]] = []
    skipped: list[str] = []
    max_zip_mb = MAX_ZIP_BYTES // (1024 * 1024)
    for filename, content in uploads:
        clean_name = (filename or "").replace("\\", "/")
        ext = Path(clean_name).suffix.lower()
        if Path(clean_name).name.lower() == "metadata.json":
            continue
        if ext == ".zip":
            if len(content) > MAX_ZIP_BYTES:
                skipped.append(f"{clean_name} (ZIP > {max_zip_mb} MB)")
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
        self._ensure_v3_columns()
        self._ensure_default_record()

    def _ensure_v3_columns(self):
        insp = sa.inspect(self.db)
        col_type = "DOUBLE PRECISION" if self.db.dialect.name == "postgresql" else "FLOAT"
        with self.db.begin() as conn:
            for tbl_name in ("studio_project", "studio_sample"):
                existing_cols = {c["name"] for c in insp.get_columns(tbl_name)}
                if "deleted_at" not in existing_cols:
                    conn.execute(
                        sa.text(f'ALTER TABLE "{tbl_name}" ADD COLUMN deleted_at {col_type}')
                    )

    def _is_default_purged(self, conn) -> bool:
        st = settings_table.c
        return bool(
            conn.scalar(
                sa.select(st.value).where(st.key == f"purged_default:{self.default_id}")
            )
        )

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
            if self._is_default_purged(conn):
                return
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
                        deleted_at=None,
                    )
                )

    def resolve(self, conn, project_id: str | None) -> tuple[str, dict[str, Any], dict[str, dict[str, Any]]]:
        explicit = (project_id or "").strip()
        p = projects_table.c
        if explicit:
            row = conn.execute(
                sa.select(projects_table).where(p.id == explicit, p.deleted_at.is_(None))
            ).mappings().first()
            if not row:
                raise HTTPException(404, "Không tìm thấy dự án")
        else:
            row = conn.execute(
                sa.select(projects_table).where(
                    p.id == self.default_id, p.deleted_at.is_(None)
                )
            ).mappings().first()
            if not row and not self._is_default_purged(conn):
                any_default = conn.scalar(
                    sa.select(p.id).where(p.id == self.default_id)
                )
                if not any_default:
                    self._ensure_default_record()
                    row = conn.execute(
                        sa.select(projects_table).where(
                            p.id == self.default_id, p.deleted_at.is_(None)
                        )
                    ).mappings().first()
            if not row:
                row = conn.execute(
                    sa.select(projects_table)
                    .where(p.deleted_at.is_(None))
                    .order_by(p.created_at.desc())
                    .limit(1)
                ).mappings().first()
            if not row:
                empty_schema = dict(TEMPLATES["object_detection"]["schema"])
                return (
                    "",
                    {
                        "id": "",
                        "name": "No active project",
                        "description": "",
                        "template": "object_detection",
                        "workflow": "single",
                        "schema": empty_schema,
                        "is_legacy": False,
                        "is_rescuepair": False,
                        "deleted_at": None,
                    },
                    {},
                )
        meta_dict = dict(row)
        meta_dict["is_rescuepair"] = is_rescuepair_project(meta_dict)
        pid = meta_dict["id"]
        if pid == self.default_id and meta_dict.get("is_legacy"):
            return pid, meta_dict, self.default_items
        s = samples_table.c
        sample_rows = conn.execute(
            sa.select(s.key, s.data)
            .where(s.project == pid, s.deleted_at.is_(None))
            .order_by(s.position, s.key)
        ).all()
        items = {r.key: dict(r.data) for r in sample_rows}
        return pid, meta_dict, items

    def list_projects(
        self,
        conn,
        user: str,
        jobs_table,
        events_table,
        current_fn,
        *,
        include_deleted: bool = False,
    ) -> list[dict[str, Any]]:
        p = projects_table.c
        s = samples_table.c
        j = jobs_table.c
        e = events_table.c

        q = sa.select(projects_table)
        if not include_deleted or user != "admin":
            q = q.where(p.deleted_at.is_(None))
        rows = conn.execute(
            q.order_by(p.deleted_at.is_not(None), p.is_legacy.desc(), p.created_at.desc())
        ).mappings().all()

        # Precompute active sample counts and first cover sample per DB-backed project
        db_counts = dict(
            conn.execute(
                sa.select(s.project, sa.func.count())
                .where(s.deleted_at.is_(None))
                .group_by(s.project)
            ).all()
        )
        cover_by_proj: dict[str, tuple[str, str]] = {}
        first_samples = conn.execute(
            sa.select(s.project, s.key, s.data)
            .where(s.deleted_at.is_(None))
            .order_by(s.project, s.position, s.key)
        ).all()
        for proj_id, skey, sdata in first_samples:
            if proj_id not in cover_by_proj and isinstance(sdata, dict):
                imgs = sdata.get("images") or {}
                side = "after" if "after" in imgs else next(iter(imgs), "")
                if side:
                    cover_by_proj[proj_id] = (skey, side)

        assigned_counts = dict(
            conn.execute(
                sa.select(j.project, sa.func.count()).group_by(j.project)
            ).all()
        )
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
            if r["is_legacy"] and self.default_items:
                first_k = next(iter(self.default_items))
                imgs = self.default_items[first_k].get("images") or {}
                cover_side = "after" if "after" in imgs else next(iter(imgs), "")
                cover_key = first_k if cover_side else ""
            else:
                cover_key, cover_side = cover_by_proj.get(pid, ("", ""))
            result.append(
                {
                    "id": pid,
                    "name": r["name"],
                    "description": r["description"],
                    "template": r["template"],
                    "workflow": r["workflow"],
                    "schema": r["schema"],
                    "capabilities": capabilities_for(r["schema"]),
                    "created_at": r["created_at"],
                    "deleted_at": r.get("deleted_at"),
                    "is_legacy": bool(r["is_legacy"]),
                    "is_rescuepair": is_rescuepair_project(dict(r)),
                    "is_default": pid == self.default_id,
                    "sample_count": total,
                    "assigned_count": int(assigned_counts.get(pid, 0)),
                    "completed_count": completed,
                    "cover_key": cover_key,
                    "cover_side": cover_side,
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
            "is_rescuepair": template == "rescuepair_audit",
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

    def _collect_sample_hashes(self, rows) -> set[str]:
        hashes: set[str] = set()
        for data in rows:
            if not isinstance(data, dict):
                continue
            for info in (data.get("images") or {}).values():
                sha = info.get("sha256")
                if isinstance(sha, str) and len(sha) == 64:
                    hashes.add(sha)
        return hashes

    def _cleanup_unreferenced_hashes(self, conn, candidate_hashes: set[str]) -> int:
        if not candidate_hashes or not hasattr(self.store, "delete_image"):
            return 0
        s = samples_table.c
        still_used = self._collect_sample_hashes(
            conn.scalars(sa.select(s.data)).all()
        )
        # Never delete images referenced by the legacy default manifest
        for it in self.default_items.values():
            for info in (it.get("images") or {}).values():
                sha = info.get("sha256")
                if sha:
                    still_used.add(sha)
        orphan_hashes = candidate_hashes - still_used
        deleted_files = 0
        for sha in orphan_hashes:
            if self.store.delete_image(sha):
                deleted_files += 1
        return deleted_files

    def delete_project(
        self,
        conn,
        project_id: str,
        jobs_table,
        events_table,
        audit_table,
        *,
        permanent: bool = False,
    ) -> dict[str, Any]:
        p = projects_table.c
        row = conn.execute(
            sa.select(p.id, p.is_legacy, p.deleted_at).where(p.id == project_id)
        ).first()
        if not row:
            raise HTTPException(404, "Không tìm thấy dự án")
        if not permanent:
            if row.deleted_at is not None:
                return {"deleted": True, "permanent": False, "id": project_id}
            conn.execute(
                projects_table.update()
                .where(p.id == project_id)
                .values(deleted_at=time.time())
            )
            return {"deleted": True, "permanent": False, "id": project_id}

        # Permanent purge with ref-counted storage cleanup
        s = samples_table.c
        sample_datas = conn.scalars(
            sa.select(s.data).where(s.project == project_id)
        ).all()
        candidate_hashes = self._collect_sample_hashes(sample_datas)
        conn.execute(events_table.delete().where(events_table.c.project == project_id))
        conn.execute(jobs_table.delete().where(jobs_table.c.project == project_id))
        conn.execute(audit_table.delete().where(audit_table.c.project == project_id))
        conn.execute(comments_table.delete().where(comments_table.c.project == project_id))
        conn.execute(sample_tags_table.delete().where(sample_tags_table.c.project == project_id))
        conn.execute(snapshots_table.delete().where(snapshots_table.c.project == project_id))
        conn.execute(samples_table.delete().where(s.project == project_id))
        conn.execute(projects_table.delete().where(p.id == project_id))
        if project_id == self.default_id:
            st = settings_table.c
            flag_key = f"purged_default:{self.default_id}"
            if not conn.scalar(sa.select(st.key).where(st.key == flag_key)):
                conn.execute(
                    settings_table.insert().values(key=flag_key, value=str(time.time()))
                )
        purged_files = self._cleanup_unreferenced_hashes(conn, candidate_hashes)
        return {
            "deleted": True,
            "permanent": True,
            "id": project_id,
            "purged_files": purged_files,
        }

    def restore_project(self, conn, project_id: str) -> dict[str, Any]:
        p = projects_table.c
        row = conn.execute(
            sa.select(projects_table).where(p.id == project_id)
        ).mappings().first()
        if not row:
            raise HTTPException(404, "Không tìm thấy dự án")
        conn.execute(
            projects_table.update().where(p.id == project_id).values(deleted_at=None)
        )
        updated = conn.execute(
            sa.select(projects_table).where(p.id == project_id)
        ).mappings().first()
        return dict(updated)

    def delete_samples(
        self,
        conn,
        project_id: str,
        keys: list[str],
        jobs_table,
        events_table,
        *,
        permanent: bool = False,
    ) -> dict[str, Any]:
        p = projects_table.c
        proj = conn.execute(
            sa.select(projects_table).where(p.id == project_id)
        ).mappings().first()
        if not proj:
            raise HTTPException(404, "Không tìm thấy dự án")
        if proj["is_legacy"]:
            raise HTTPException(
                409,
                "Dự án manifest mặc định chỉ đọc; không thể xóa từng mẫu trực tiếp trên web.",
            )
        s = samples_table.c
        j = jobs_table.c
        e = events_table.c
        clean_req = list(dict.fromkeys(keys))
        q = sa.select(s.key, s.data).where(s.project == project_id, s.key.in_(clean_req))
        if not permanent:
            q = q.where(s.deleted_at.is_(None))
        matched = conn.execute(q).all()
        clean_keys = [r.key for r in matched]
        if not clean_keys:
            raise HTTPException(404, "Không tìm thấy mẫu cần xóa")

        if not permanent:
            conn.execute(
                samples_table.update()
                .where(s.project == project_id, s.key.in_(clean_keys))
                .values(deleted_at=time.time())
            )
            return {"deleted": len(clean_keys), "keys": clean_keys, "permanent": False}

        candidate_hashes = self._collect_sample_hashes([r.data for r in matched])
        conn.execute(
            events_table.delete().where(e.project == project_id, e.key.in_(clean_keys))
        )
        conn.execute(
            jobs_table.delete().where(j.project == project_id, j.key.in_(clean_keys))
        )
        conn.execute(
            comments_table.delete().where(
                comments_table.c.project == project_id,
                comments_table.c.key.in_(clean_keys),
            )
        )
        conn.execute(
            sample_tags_table.delete().where(
                sample_tags_table.c.project == project_id,
                sample_tags_table.c.key.in_(clean_keys),
            )
        )
        conn.execute(
            samples_table.delete().where(s.project == project_id, s.key.in_(clean_keys))
        )
        purged_files = self._cleanup_unreferenced_hashes(conn, candidate_hashes)
        return {
            "deleted": len(clean_keys),
            "keys": clean_keys,
            "permanent": True,
            "purged_files": purged_files,
        }

    def list_trashed_samples(self, conn, project_id: str) -> list[dict[str, Any]]:
        s = samples_table.c
        rows = conn.execute(
            sa.select(s.key, s.deleted_at, s.data)
            .where(s.project == project_id, s.deleted_at.is_not(None))
            .order_by(s.deleted_at.desc())
        ).all()
        return [
            {
                "id": r.key,
                "deleted_at": r.deleted_at,
                "sides": list((r.data.get("images") or {}).keys()) if isinstance(r.data, dict) else [],
            }
            for r in rows
        ]

    def restore_samples(self, conn, project_id: str, keys: list[str]) -> dict[str, Any]:
        s = samples_table.c
        clean_keys = list(dict.fromkeys(keys))
        res = conn.execute(
            samples_table.update()
            .where(s.project == project_id, s.key.in_(clean_keys), s.deleted_at.is_not(None))
            .values(deleted_at=None)
        )
        return {"restored": int(res.rowcount or 0)}

    # --- Wave 2: Guidelines, Pinned Comments, Sample Tags ---

    def update_guidelines(self, conn, project_id: str, guidelines: str) -> dict[str, Any]:
        p = projects_table.c
        row = conn.execute(
            sa.select(projects_table).where(p.id == project_id, p.deleted_at.is_(None))
        ).mappings().first()
        if not row:
            raise HTTPException(404, "Không tìm thấy dự án")
        text = (guidelines or "").strip()[:20000]
        next_schema = dict(row["schema"] or {})
        next_schema["guidelines"] = text
        conn.execute(
            projects_table.update().where(p.id == project_id).values(schema=next_schema)
        )
        return {"project": project_id, "guidelines": text}

    def list_comments(self, conn, project_id: str, key: str) -> list[dict[str, Any]]:
        c = comments_table.c
        rows = conn.execute(
            sa.select(comments_table)
            .where(c.project == project_id, c.key == key)
            .order_by(c.created_at.asc())
        ).mappings().all()
        return [dict(r) for r in rows]

    def open_comment_counts(self, conn, project_id: str) -> dict[str, int]:
        c = comments_table.c
        rows = conn.execute(
            sa.select(c.key, sa.func.count().label("n"))
            .where(c.project == project_id, c.resolved.is_(False))
            .group_by(c.key)
        ).all()
        return {r.key: int(r.n) for r in rows}

    def add_comment(
        self,
        conn,
        project_id: str,
        key: str,
        *,
        author: str,
        body: str,
        side: str = "real",
        x: float | None = None,
        y: float | None = None,
    ) -> dict[str, Any]:
        clean_body = (body or "").strip()
        if not clean_body:
            raise HTTPException(422, "Nội dung ghi chú không được để trống")
        if len(clean_body) > 1000:
            raise HTTPException(422, "Nội dung ghi chú tối đa 1000 ký tự")
        nx = max(0.0, min(1.0, float(x))) if x is not None else None
        ny = max(0.0, min(1.0, float(y))) if y is not None else None
        cid = secrets.token_hex(6)
        now = time.time()
        record = {
            "id": cid,
            "project": project_id,
            "key": key,
            "side": (side or "real")[:32],
            "x": nx,
            "y": ny,
            "author": author,
            "body": clean_body,
            "resolved": False,
            "resolved_by": "",
            "created_at": now,
            "resolved_at": None,
        }
        conn.execute(comments_table.insert().values(**record))
        return record

    def update_comment(
        self,
        conn,
        project_id: str,
        comment_id: str,
        *,
        actor: str,
        is_admin: bool,
        resolved: bool | None = None,
        body: str | None = None,
    ) -> dict[str, Any]:
        c = comments_table.c
        row = conn.execute(
            sa.select(comments_table).where(c.project == project_id, c.id == comment_id)
        ).mappings().first()
        if not row:
            raise HTTPException(404, "Không tìm thấy bình luận")
        updates: dict[str, Any] = {}
        if body is not None:
            if not is_admin and row["author"] != actor:
                raise HTTPException(403, "Chỉ tác giả hoặc quản trị viên mới được sửa nội dung")
            clean_body = body.strip()
            if not clean_body:
                raise HTTPException(422, "Nội dung không được để trống")
            updates["body"] = clean_body[:1000]
        if resolved is not None:
            updates["resolved"] = bool(resolved)
            updates["resolved_by"] = actor if resolved else ""
            updates["resolved_at"] = time.time() if resolved else None
        if updates:
            conn.execute(
                comments_table.update()
                .where(c.project == project_id, c.id == comment_id)
                .values(**updates)
            )
        updated = conn.execute(
            sa.select(comments_table).where(c.project == project_id, c.id == comment_id)
        ).mappings().first()
        return dict(updated)

    def delete_comment(
        self,
        conn,
        project_id: str,
        comment_id: str,
        *,
        actor: str,
        is_admin: bool,
    ) -> dict[str, Any]:
        c = comments_table.c
        row = conn.execute(
            sa.select(c.author).where(c.project == project_id, c.id == comment_id)
        ).first()
        if not row:
            raise HTTPException(404, "Không tìm thấy bình luận")
        if not is_admin and row.author != actor:
            raise HTTPException(403, "Chỉ tác giả hoặc quản trị viên mới được xóa bình luận")
        conn.execute(
            comments_table.delete().where(c.project == project_id, c.id == comment_id)
        )
        return {"deleted": True, "id": comment_id}

    def list_project_tags(self, conn, project_id: str) -> dict[str, Any]:
        t = sample_tags_table.c
        rows = conn.execute(
            sa.select(t.key, t.tag)
            .where(t.project == project_id)
            .order_by(t.tag.asc())
        ).all()
        by_sample: dict[str, list[str]] = {}
        counts: dict[str, int] = {}
        for r in rows:
            by_sample.setdefault(r.key, []).append(r.tag)
            counts[r.tag] = counts.get(r.tag, 0) + 1
        return {"by_sample": by_sample, "counts": counts}

    def get_sample_tags(self, conn, project_id: str, key: str) -> list[str]:
        t = sample_tags_table.c
        return list(
            conn.scalars(
                sa.select(t.tag)
                .where(t.project == project_id, t.key == key)
                .order_by(t.tag.asc())
            ).all()
        )

    def set_sample_tags(
        self, conn, project_id: str, key: str, tags: list[str], actor: str
    ) -> list[str]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for raw in tags:
            slug = re.sub(r"[^a-zA-Z0-9_\-\u00C0-\u024F\u1E00-\u1EFF ]+", "", str(raw).strip())
            slug = re.sub(r"\s+", "_", slug).strip("_-")[:32]
            if not slug or slug.lower() in seen:
                continue
            seen.add(slug.lower())
            cleaned.append(slug)
            if len(cleaned) >= 16:
                break
        t = sample_tags_table.c
        conn.execute(
            sample_tags_table.delete().where(t.project == project_id, t.key == key)
        )
        now = time.time()
        for tag in cleaned:
            conn.execute(
                sample_tags_table.insert().values(
                    project=project_id,
                    key=key,
                    tag=tag,
                    created_by=actor,
                    created_at=now,
                )
            )
        return sorted(cleaned)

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
        metadata_map = extract_uploaded_metadata(uploads)

        schema = proj["schema"]
        is_pair = schema.get("image_layout") == "pair"
        is_rescuepair = is_rescuepair_project(proj)
        sample_ontology = "v2.1" if is_rescuepair else "dynamic"
        valid_classes = set(
            legacy_classes("v2.1") if is_rescuepair else schema_class_names(schema)
        )
        base_mode = "independent" if proj["workflow"] == "consensus" else "blank"
        existing_keys = set(existing_items)
        s = samples_table.c
        max_pos = conn.scalar(
            sa.select(sa.func.max(s.position)).where(s.project == pid)
        )
        pos = (max_pos if max_pos is not None else -1) + 1

        added: list[str] = []
        unpaired: list[str] = []

        def lookup_meta(*candidates: str) -> dict[str, Any]:
            for cand in candidates:
                if not cand:
                    continue
                for variant in (cand, cand.lower(), slugify_sample_id(cand).lower()):
                    if variant in metadata_map:
                        return metadata_map[variant]
            return {}

        def apply_sample_metadata(sample: dict[str, Any], meta_entry: dict[str, Any]) -> None:
            if not meta_entry:
                return
            instr = str(meta_entry.get("instruction") or "").strip()
            if instr:
                sample["instruction"] = instr
            for opt_key in ("target_class", "disaster", "viewpoint", "filter_passed", "batch"):
                if opt_key in meta_entry and meta_entry[opt_key] is not None:
                    sample[opt_key] = meta_entry[opt_key]
            if base_mode == "independent":
                return
            raw_props = meta_entry.get("proposals")
            has_pair_objs = isinstance(meta_entry.get("before_objects"), list) or isinstance(
                meta_entry.get("after_objects"), list
            )
            payload: Any = None
            if isinstance(raw_props, list) and raw_props:
                payload = [
                    dict(p, sample_id=sample["id"])
                    for p in raw_props
                    if isinstance(p, dict)
                ]
            elif has_pair_objs:
                payload = {
                    "pairs": [
                        {
                            "pair_id": sample["id"],
                            "before_objects": meta_entry.get("before_objects") or [],
                            "after_objects": meta_entry.get("after_objects") or [],
                        }
                    ]
                }
            if payload is not None:
                parsed = parse_predictions_payload(
                    payload, {sample["id"]: sample}, valid_classes
                )
                props = parsed.get(sample["id"], [])
                if props:
                    sample["proposals"] = props
                    sample["mode"] = "assisted"
                    sample["method"] = "pair" if is_pair else "after_only"
                    sample["run"] = str(meta_entry.get("run") or "zip-metadata")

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
                stem = Path(filename).stem
                key = unique_key(stem)
                try:
                    quality = compute_image_quality(raw)
                except Exception:
                    quality = None
                sample = {
                    "id": key,
                    "first": "A1" if pos % 2 == 0 else "A2",
                    "mode": base_mode,
                    "ontology": sample_ontology,
                    "images": {
                        "real": {"sha256": sha, "size": size, "filename": Path(filename).name}
                    },
                    "quality": quality,
                    "proposals": [],
                    "instruction": "",
                }
                apply_sample_metadata(sample, lookup_meta(stem, key, Path(filename).name))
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
                try:
                    quality = compute_image_quality(sides["after"][1])
                except Exception:
                    quality = None
                sample = {
                    "id": key,
                    "first": "A1" if pos % 2 == 0 else "A2",
                    "mode": base_mode,
                    "ontology": sample_ontology,
                    "images": images,
                    "quality": quality,
                    "proposals": [],
                    "instruction": "",
                }
                apply_sample_metadata(sample, lookup_meta(stem, key))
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

    # --- Wave 3: Manifest-Only Dataset Snapshots & Personal API Tokens ---

    def create_snapshot(
        self,
        conn,
        project_id: str,
        *,
        name: str,
        notes: str,
        created_by: str,
        split_config: dict[str, Any],
        manifest: dict[str, Any],
        sample_count: int,
        box_count: int,
    ) -> dict[str, Any]:
        sid = "snap-" + secrets.token_hex(6)
        now = time.time()
        clean_name = name.strip()[:80]
        if not clean_name:
            raise HTTPException(422, "Tên Snapshot không được để trống")
        conn.execute(
            snapshots_table.insert().values(
                id=sid,
                project=project_id,
                name=clean_name,
                notes=(notes or "").strip()[:500],
                created_by=created_by,
                created_at=now,
                sample_count=sample_count,
                box_count=box_count,
                split_config=split_config,
                manifest=manifest,
            )
        )
        return {
            "id": sid,
            "project": project_id,
            "name": clean_name,
            "notes": (notes or "").strip()[:500],
            "created_by": created_by,
            "created_at": now,
            "sample_count": sample_count,
            "box_count": box_count,
            "split_config": split_config,
        }

    def list_snapshots(self, conn, project_id: str) -> list[dict[str, Any]]:
        sn = snapshots_table.c
        rows = conn.execute(
            sa.select(
                sn.id,
                sn.project,
                sn.name,
                sn.notes,
                sn.created_by,
                sn.created_at,
                sn.sample_count,
                sn.box_count,
                sn.split_config,
            )
            .where(sn.project == project_id)
            .order_by(sn.created_at.desc())
        ).mappings().all()
        return [dict(r) for r in rows]

    def get_snapshot(self, conn, project_id: str, snap_id: str) -> dict[str, Any]:
        sn = snapshots_table.c
        row = conn.execute(
            sa.select(snapshots_table).where(sn.project == project_id, sn.id == snap_id)
        ).mappings().first()
        if not row:
            raise HTTPException(404, "Không tìm thấy Snapshot")
        return dict(row)

    def delete_snapshot(self, conn, project_id: str, snap_id: str) -> dict[str, Any]:
        sn = snapshots_table.c
        res = conn.execute(
            snapshots_table.delete().where(sn.project == project_id, sn.id == snap_id)
        )
        if not res.rowcount:
            raise HTTPException(404, "Không tìm thấy Snapshot")
        return {"deleted": True, "id": snap_id}

    def create_api_token(
        self, conn, owner: str, name: str, scope: str = "read_only"
    ) -> dict[str, Any]:
        if scope not in ("read_only", "read_write"):
            raise HTTPException(422, "Phạm vi token phải là read_only hoặc read_write")
        clean_name = name.strip()[:64]
        if not clean_name:
            raise HTTPException(422, "Tên token không được để trống")
        tid = "tok-" + secrets.token_hex(6)
        raw_secret = "atr_" + secrets.token_urlsafe(32)
        digest_hex = hashlib.sha256(raw_secret.encode("utf-8")).hexdigest()
        prefix = raw_secret[:12] + "…"
        now = time.time()
        conn.execute(
            api_tokens_table.insert().values(
                id=tid,
                owner=owner,
                name=clean_name,
                scope=scope,
                prefix=prefix,
                token_hash=digest_hex,
                created_at=now,
                last_used_at=None,
            )
        )
        return {
            "id": tid,
            "owner": owner,
            "name": clean_name,
            "scope": scope,
            "prefix": prefix,
            "token": raw_secret,
            "created_at": now,
        }

    def list_api_tokens(self, conn, owner: str) -> list[dict[str, Any]]:
        tk = api_tokens_table.c
        rows = conn.execute(
            sa.select(
                tk.id,
                tk.owner,
                tk.name,
                tk.scope,
                tk.prefix,
                tk.created_at,
                tk.last_used_at,
            )
            .where(tk.owner == owner)
            .order_by(tk.created_at.desc())
        ).mappings().all()
        return [dict(r) for r in rows]

    def delete_api_token(
        self, conn, token_id: str, owner: str, is_admin: bool = False
    ) -> dict[str, Any]:
        tk = api_tokens_table.c
        q = sa.select(tk.owner).where(tk.id == token_id)
        row = conn.execute(q).first()
        if not row:
            raise HTTPException(404, "Không tìm thấy API token")
        if not is_admin and row.owner != owner:
            raise HTTPException(403, "Không có quyền thu hồi token này")
        conn.execute(api_tokens_table.delete().where(tk.id == token_id))
        return {"deleted": True, "id": token_id}

    def resolve_api_token(self, conn, raw_token: str) -> tuple[str, str] | None:
        if not raw_token or not raw_token.startswith("atr_"):
            return None
        digest_hex = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        tk = api_tokens_table.c
        row = conn.execute(
            sa.select(tk.id, tk.owner, tk.scope).where(tk.token_hash == digest_hex)
        ).first()
        if not row:
            return None
        return row.owner, row.scope
