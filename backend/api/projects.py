"""Multi-project CRUD, built-in templates, and web dataset upload API."""

from __future__ import annotations

import base64
import ipaddress
import json
import socket
import time
from typing import Any
from urllib.parse import urlparse

import httpx
import sqlalchemy as sa
from fastapi import Body, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from backend.domain.capabilities import CAPABILITY_MATRIX
from backend.domain.data_engine import (
    compute_dataset_health,
    compute_error_analysis,
    compute_group_split,
    compute_image_quality,
    export_split_zip,
    local_sam_segment,
    parse_coco_annotations,
    parse_yolo_zip_annotations,
)
from backend.domain.formats import (
    export_coco,
    export_csv,
    export_rescuepair_json,
    export_voc_zip,
    export_yolo_zip,
    parse_predictions_payload,
)
from backend.domain.iaa import compute_pair_iaa
from backend.domain.model import Draft
from backend.domain.schema import TEMPLATES, schema_class_names
from backend.services.projects import samples_table
from backend.services.workflow import current


class ProjectCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=500)
    template: str = "object_detection"
    workflow: str = "single"
    schema_config: dict[str, Any] | None = Field(default=None, alias="schema")

    model_config = {"populate_by_name": True}


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    workflow: str | None = None
    schema_config: dict[str, Any] | None = Field(default=None, alias="schema")

    model_config = {"populate_by_name": True}


class SampleDeleteBatch(BaseModel):
    keys: list[str] = Field(min_length=1, max_length=500)


class GuidelinesUpdate(BaseModel):
    guidelines: str = Field(default="", max_length=20000)


class CommentCreate(BaseModel):
    side: str = Field(default="real", max_length=32)
    x: float | None = Field(default=None, ge=0.0, le=1.0)
    y: float | None = Field(default=None, ge=0.0, le=1.0)
    body: str = Field(min_length=1, max_length=1000)


class CommentUpdate(BaseModel):
    resolved: bool | None = None
    body: str | None = Field(default=None, min_length=1, max_length=1000)


class SampleTagsUpdate(BaseModel):
    tags: list[str] = Field(default_factory=list, max_length=16)


class QaActionRequest(BaseModel):
    action: str = Field(pattern=r"^(approve|return)$")
    reason: str = Field(default="", max_length=500)
    side: str = Field(default="real", max_length=32)


class SnapshotCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    notes: str = Field(default="", max_length=500)
    train_ratio: float = Field(default=0.7, ge=0.0, le=1.0)
    val_ratio: float = Field(default=0.2, ge=0.0, le=1.0)
    test_ratio: float = Field(default=0.1, ge=0.0, le=1.0)
    group_by: str = Field(default="none", pattern=r"^(none|prefix|folder)$")
    seed: int = Field(default=42, ge=0, le=999999)


class BatchPrelabelRequest(BaseModel):
    keys: list[str] = Field(default_factory=list, max_length=50)
    only_unlabeled: bool = True


class SamSegmentRequest(BaseModel):
    side: str = Field(default="real", max_length=32)
    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    tolerance: int = Field(default=34, ge=8, le=100)


class ErrorAnalysisRequest(BaseModel):
    predictions: Any | None = None
    iou_thresh: float = Field(default=0.5, ge=0.1, le=0.95)
    conf_thresh: float = Field(default=0.25, ge=0.0, le=0.99)


class ApiTokenCreate(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    scope: str = Field(default="read_only", pattern=r"^(read_only|read_write)$")


def register_projects(app, db, projects, auth, manager, jobs, events, audit, log_project):
    @app.get("/api/templates")
    def list_templates(_=auth):
        return list(TEMPLATES.values())

    @app.get("/api/capabilities")
    def list_capabilities(_=auth):
        return CAPABILITY_MATRIX

    @app.get("/api/projects")
    def list_projects(include_deleted: bool = False, u=auth):
        with db.connect() as conn:
            return projects.list_projects(
                conn,
                u,
                jobs,
                events,
                current,
                include_deleted=include_deleted,
            )

    @app.post("/api/projects")
    def create_project(body: ProjectCreate, _=manager):
        with db.begin() as conn:
            created = projects.create_project(
                conn,
                name=body.name,
                description=body.description,
                template=body.template,
                workflow=body.workflow,
                schema_override=body.schema_config,
            )
            log_project(
                conn,
                created["id"],
                "project_create",
                {"name": created["name"], "template": created["template"], "workflow": created["workflow"]},
            )
        return created

    @app.patch("/api/projects/{project_id}")
    def update_project(project_id: str, body: ProjectUpdate, _=manager):
        with db.begin() as conn:
            updated = projects.update_project(
                conn,
                project_id,
                name=body.name,
                description=body.description,
                workflow=body.workflow,
                schema=body.schema_config,
            )
            log_project(conn, project_id, "project_update", {"name": updated["name"]})
        return updated

    @app.delete("/api/projects/{project_id}")
    def delete_project(project_id: str, permanent: bool = False, _=manager):
        with db.begin() as conn:
            res = projects.delete_project(
                conn, project_id, jobs, events, audit, permanent=permanent
            )
            if not permanent:
                log_project(conn, project_id, "project_trash", {"name": project_id})
        return res

    @app.post("/api/projects/{project_id}/restore")
    def restore_project(project_id: str, _=manager):
        with db.begin() as conn:
            restored = projects.restore_project(conn, project_id)
            log_project(
                conn, project_id, "project_restore", {"name": restored["name"]}
            )
        return restored

    @app.delete("/api/projects/{project_id}/samples/{key}")
    def delete_single_sample(
        project_id: str, key: str, permanent: bool = False, _=manager
    ):
        with db.begin() as conn:
            result = projects.delete_samples(
                conn, project_id, [key], jobs, events, permanent=permanent
            )
            log_project(
                conn,
                project_id,
                "sample_purge" if permanent else "sample_delete",
                {"name": key, "deleted": result["deleted"]},
            )
        return result

    @app.post("/api/projects/{project_id}/samples/delete")
    def delete_samples_batch(
        project_id: str,
        body: SampleDeleteBatch,
        permanent: bool = False,
        _=manager,
    ):
        with db.begin() as conn:
            result = projects.delete_samples(
                conn, project_id, body.keys, jobs, events, permanent=permanent
            )
            log_project(
                conn,
                project_id,
                "sample_purge" if permanent else "sample_delete",
                {"name": f"{result['deleted']} mẫu", "deleted": result["deleted"]},
            )
        return result

    @app.get("/api/projects/{project_id}/trash/samples")
    def list_trashed_samples(project_id: str, _=manager):
        with db.connect() as conn:
            return projects.list_trashed_samples(conn, project_id)

    @app.post("/api/projects/{project_id}/samples/restore")
    def restore_samples(project_id: str, body: SampleDeleteBatch, _=manager):
        with db.begin() as conn:
            result = projects.restore_samples(conn, project_id, body.keys)
            log_project(
                conn,
                project_id,
                "sample_restore",
                {"name": f"{result['restored']} mẫu"},
            )
        return result

    @app.get("/api/projects/{project_id}/gallery")
    def project_gallery(project_id: str, _=manager):
        with db.connect() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            e, j = events.c, jobs.c
            assigned = {
                r.key: r
                for r in conn.execute(sa.select(jobs).where(j.project == pid))
            }
            latest_revs = conn.execute(
                sa.select(e.key, e.actor, e.rev, e.final, e.data)
                .where(e.project == pid)
                .order_by(e.rev.desc())
            ).all()
            tag_info = projects.list_project_tags(conn, pid)
            open_comments = projects.open_comment_counts(conn, pid)
        by_sample_tags = tag_info["by_sample"]
        by_key_actor: dict[tuple[str, str], Any] = {}
        latest_any: dict[str, Any] = {}
        for r in latest_revs:
            if (r.key, r.actor) not in by_key_actor:
                by_key_actor[(r.key, r.actor)] = r
            if r.key not in latest_any:
                latest_any[r.key] = r

        single_step = pmeta.get("workflow") == "single"
        cards = []
        for key, it in pitems.items():
            job = assigned.get(key)
            a, b = (job.a, job.b) if job else ("", "")
            ra = by_key_actor.get((key, a)) if a else None
            rb = by_key_actor.get((key, b)) if b else None
            r_best = (
                rb
                if (rb and rb.final)
                else ra
                if (ra and ra.final)
                else rb or ra or latest_any.get(key)
            )
            finished = [
                actor
                for actor, rev in ((a, ra), (b, rb))
                if actor and rev and rev.final
            ]
            req_done = 1 if single_step or not b else 2
            stage = (
                "done"
                if (job and len(finished) >= req_done)
                else "review"
                if (job and not single_step and it["mode"] != "independent" and ra and ra.final)
                else "draft"
                if (job and (job.started or ra or rb))
                else "todo"
                if job
                else "unassigned"
            )
            imgs = it.get("images") or {}
            thumb_side = "after" if "after" in imgs else next(iter(imgs), "real")
            thumb_size = imgs.get(thumb_side, {}).get("size", [1, 1])
            draft_data = r_best.data if r_best else {}
            boxes = [
                {
                    "cls": bx.get("cls", ""),
                    "xy": bx.get("xy", [0, 0, 0, 0]),
                    "shape": bx.get("shape", "bbox"),
                    "points": bx.get("points", []),
                    "angle": bx.get("angle", 0),
                }
                for bx in draft_data.get("boxes", [])
                if bx.get("side") == thumb_side and bx.get("decision") != "rejected"
            ]
            all_active_boxes = [
                bx
                for bx in draft_data.get("boxes", [])
                if bx.get("decision") != "rejected"
            ]
            classes_present = sorted(
                {bx.get("cls", "") for bx in all_active_boxes if bx.get("cls")}
                | set(draft_data.get("labels", []))
            )
            cards.append(
                {
                    "id": key,
                    "mode": it["mode"],
                    "sides": list(imgs.keys()),
                    "thumb_side": thumb_side,
                    "size": thumb_size,
                    "a": a,
                    "b": b,
                    "started": bool(job and job.started),
                    "version": job.version if job else 0,
                    "finished": finished,
                    "stage": stage,
                    "box_count": len(all_active_boxes),
                    "labels": draft_data.get("labels", []),
                    "classes": classes_present,
                    "overlays": boxes[:40],
                    "tags": by_sample_tags.get(key, []),
                    "open_comments": open_comments.get(key, 0),
                }
            )
        return {
            "project": pid,
            "workflow": pmeta.get("workflow", "two_step"),
            "schema": pmeta.get("schema"),
            "tag_counts": tag_info["counts"],
            "cards": cards,
        }

    # --- Wave 2: Project Guidelines, Pinned Comments, Sample Tags, QA Queue ---

    @app.put("/api/projects/{project_id}/guidelines")
    def update_project_guidelines(
        project_id: str, body: GuidelinesUpdate, _=manager
    ):
        with db.begin() as conn:
            res = projects.update_guidelines(conn, project_id, body.guidelines)
            log_project(conn, project_id, "guidelines_update", {"len": len(res["guidelines"])})
        return res

    def _assert_sample_access(conn, project_id: str, key: str, u: str):
        pid, pmeta, pitems = projects.resolve(conn, project_id)
        if key not in pitems:
            raise HTTPException(404, "Không tìm thấy mẫu")
        if u != "admin":
            j = jobs.c
            assigned_row = conn.execute(
                sa.select(j.a, j.b).where(j.project == pid, j.key == key)
            ).first()
            if not assigned_row or u not in (assigned_row.a, assigned_row.b):
                raise HTTPException(403, "Không có quyền truy cập mẫu này")
        return pid, pmeta, pitems[key]

    @app.get("/api/projects/{project_id}/samples/{key}/comments")
    def get_sample_comments(project_id: str, key: str, u=auth):
        with db.connect() as conn:
            pid, _, _ = _assert_sample_access(conn, project_id, key, u)
            return projects.list_comments(conn, pid, key)

    @app.post("/api/projects/{project_id}/samples/{key}/comments")
    def create_sample_comment(
        project_id: str, key: str, body: CommentCreate, u=auth
    ):
        with db.begin() as conn:
            pid, _, _ = _assert_sample_access(conn, project_id, key, u)
            return projects.add_comment(
                conn,
                pid,
                key,
                author=u,
                body=body.body,
                side=body.side,
                x=body.x,
                y=body.y,
            )

    @app.patch("/api/projects/{project_id}/comments/{comment_id}")
    def patch_sample_comment(
        project_id: str, comment_id: str, body: CommentUpdate, u=auth
    ):
        with db.begin() as conn:
            pid, _, _ = projects.resolve(conn, project_id)
            return projects.update_comment(
                conn,
                pid,
                comment_id,
                actor=u,
                is_admin=(u == "admin"),
                resolved=body.resolved,
                body=body.body,
            )

    @app.delete("/api/projects/{project_id}/comments/{comment_id}")
    def remove_sample_comment(project_id: str, comment_id: str, u=auth):
        with db.begin() as conn:
            pid, _, _ = projects.resolve(conn, project_id)
            return projects.delete_comment(
                conn, pid, comment_id, actor=u, is_admin=(u == "admin")
            )

    @app.get("/api/projects/{project_id}/tags")
    def list_project_tags_route(project_id: str, _=auth):
        with db.connect() as conn:
            pid, _, _ = projects.resolve(conn, project_id)
            return projects.list_project_tags(conn, pid)

    @app.put("/api/projects/{project_id}/samples/{key}/tags")
    def update_sample_tags_route(
        project_id: str, key: str, body: SampleTagsUpdate, u=auth
    ):
        with db.begin() as conn:
            pid, _, _ = _assert_sample_access(conn, project_id, key, u)
            tags = projects.set_sample_tags(conn, pid, key, body.tags, u)
            return {"project": pid, "key": key, "tags": tags}

    @app.get("/api/projects/{project_id}/qa-queue")
    def get_qa_queue(project_id: str, _=manager):
        with db.connect() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            e, j = events.c, jobs.c
            assigned = {
                r.key: r
                for r in conn.execute(sa.select(jobs).where(j.project == pid))
            }
            latest_revs = conn.execute(
                sa.select(e.key, e.actor, e.rev, e.final, e.at, e.data)
                .where(e.project == pid)
                .order_by(e.rev.desc())
            ).all()
            tag_info = projects.list_project_tags(conn, pid)
            open_comments = projects.open_comment_counts(conn, pid)

        by_key_actor: dict[tuple[str, str], Any] = {}
        latest_any: dict[str, Any] = {}
        for r in latest_revs:
            if (r.key, r.actor) not in by_key_actor:
                by_key_actor[(r.key, r.actor)] = r
            if r.key not in latest_any:
                latest_any[r.key] = r

        workflow = pmeta.get("workflow", "two_step")
        supports_iaa = workflow == "consensus"
        single_step = workflow == "single"
        by_sample_tags = tag_info["by_sample"]

        items = []
        counts = {
            "total": 0,
            "pending_review": 0,
            "open_comments": 0,
            "low_iaa": 0,
            "approved": 0,
            "needs_rework": 0,
        }
        for key, it in pitems.items():
            job = assigned.get(key)
            a, b = (job.a, job.b) if job else ("", "")
            ra = by_key_actor.get((key, a)) if a else None
            rb = by_key_actor.get((key, b)) if b else None
            r_best = (
                rb
                if (rb and rb.final)
                else ra
                if (ra and ra.final)
                else rb or ra or latest_any.get(key)
            )
            finished = [
                actor
                for actor, rev in ((a, ra), (b, rb))
                if actor and rev and rev.final
            ]
            req_done = 1 if single_step or not b else 2
            stage = (
                "done"
                if (job and len(finished) >= req_done)
                else "review"
                if (job and not single_step and it["mode"] != "independent" and ra and ra.final)
                else "draft"
                if (job and (job.started or ra or rb))
                else "todo"
                if job
                else "unassigned"
            )
            tags = by_sample_tags.get(key, [])
            open_c = open_comments.get(key, 0)
            iaa_score: float | None = None
            if supports_iaa and ra and rb and ra.final and rb.final:
                iaa_res = compute_pair_iaa(ra.data or {}, rb.data or {})
                iaa_score = float(iaa_res["f1"])
            imgs = it.get("images") or {}
            thumb_side = "after" if "after" in imgs else next(iter(imgs), "real")
            draft_data = r_best.data if r_best else {}
            box_count = sum(
                1
                for bx in draft_data.get("boxes", [])
                if bx.get("decision") != "rejected"
            )
            qa_state = (
                "approved"
                if "qa_approved" in tags
                else "needs_rework"
                if "needs_rework" in tags
                else "pending_review"
                if stage in ("review", "done")
                else stage
            )
            counts["total"] += 1
            if qa_state == "pending_review":
                counts["pending_review"] += 1
            if qa_state == "approved":
                counts["approved"] += 1
            if qa_state == "needs_rework":
                counts["needs_rework"] += 1
            if open_c > 0:
                counts["open_comments"] += 1
            if supports_iaa and iaa_score is not None and iaa_score < 0.7:
                counts["low_iaa"] += 1

            items.append(
                {
                    "id": key,
                    "stage": stage,
                    "qa_state": qa_state,
                    "a": a,
                    "b": b,
                    "finished": finished,
                    "box_count": box_count,
                    "open_comments": open_c,
                    "tags": tags,
                    "iaa_score": iaa_score,
                    "updated_at": r_best.at if r_best else None,
                    "thumb_side": thumb_side,
                }
            )

        # Prioritize needs_rework, open_comments, low_iaa, pending_review
        def _sort_key(row: dict[str, Any]):
            return (
                0 if row["qa_state"] == "needs_rework" else 1,
                0 if row["open_comments"] > 0 else 1,
                0 if (row["iaa_score"] is not None and row["iaa_score"] < 0.7) else 1,
                0 if row["qa_state"] == "pending_review" else 1,
                row["id"],
            )

        items.sort(key=_sort_key)
        return {
            "project": pid,
            "workflow": workflow,
            "supports_iaa": supports_iaa,
            "counts": counts,
            "items": items,
        }

    @app.post("/api/projects/{project_id}/qa-action/{key}")
    def run_qa_action(
        project_id: str, key: str, body: QaActionRequest, _=manager
    ):
        with db.begin() as conn:
            pid, _, pitems = projects.resolve(conn, project_id)
            if key not in pitems:
                raise HTTPException(404, "Không tìm thấy mẫu")
            existing_tags = set(projects.get_sample_tags(conn, pid, key))
            created_comment = None
            if body.action == "approve":
                existing_tags.discard("needs_rework")
                existing_tags.add("qa_approved")
                new_tags = projects.set_sample_tags(
                    conn, pid, key, sorted(existing_tags), "admin"
                )
                log_project(conn, pid, "qa_approve", {"key": key})
            else:
                reason = body.reason.strip() or "Yêu cầu kiểm tra và gán lại nhãn"
                existing_tags.discard("qa_approved")
                existing_tags.add("needs_rework")
                new_tags = projects.set_sample_tags(
                    conn, pid, key, sorted(existing_tags), "admin"
                )
                created_comment = projects.add_comment(
                    conn,
                    pid,
                    key,
                    author="admin",
                    body=f"[QA Return] {reason}",
                    side=body.side,
                )
                log_project(conn, pid, "qa_return", {"key": key, "reason": reason})
            return {
                "project": pid,
                "key": key,
                "action": body.action,
                "tags": new_tags,
                "comment": created_comment,
            }

    @app.post("/api/projects/{project_id}/upload")
    async def upload_dataset(
        project_id: str,
        files: list[UploadFile] = File(...),
        _=manager,
    ):
        if not files:
            raise HTTPException(422, "Vui lòng chọn ít nhất một tệp ảnh hoặc ZIP.")
        payloads: list[tuple[str, bytes]] = []
        for f in files:
            data = await f.read()
            payloads.append((f.filename or "image.png", data))
        with db.begin() as conn:
            result = projects.add_uploaded_samples(conn, project_id, payloads)
            log_project(
                conn,
                project_id,
                "dataset_upload",
                {"name": f"{result['added']} mẫu", "added": result["added"]},
            )
        return result

    @app.get("/api/projects/{project_id}/export")
    def export_project_format(
        project_id: str,
        format: str = Query(default="coco"),
        _=manager,
    ):
        fmt = format.lower().strip()
        if fmt not in ("yolo", "coco", "voc", "csv", "rescuepair"):
            raise HTTPException(
                422, "Định dạng xuất hỗ trợ: rescuepair, yolo, coco, voc, csv."
            )
        with db.connect() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            e, j = events.c, jobs.c
            assigned = {
                r.key: r
                for r in conn.execute(sa.select(jobs).where(j.project == pid))
            }
            finals = {
                (r.key, r.actor): r.data
                for r in conn.execute(
                    sa.select(e.key, e.actor, e.data).where(
                        e.project == pid, e.final, current(events)
                    )
                )
            }
        # Prefer Step 2 (reviewed) if present, otherwise Step 1
        drafts_by_key: dict[str, dict[str, Any]] = {}
        records_by_key: dict[str, dict[str, Any]] = {}
        for key, job in assigned.items():
            it = pitems.get(key)
            if not it:
                continue
            a_data = finals.get((key, job.a)) if job.a else None
            b_data = finals.get((key, job.b)) if job.b else None
            if b_data is not None:
                drafts_by_key[key] = b_data
                independent = it.get("mode") == "independent"
                step = "independent_B" if independent else "reviewed"
                users = [job.b] if independent else ([job.a, job.b] if job.a else [job.b])
                secs = float(b_data.get("seconds", 0.0)) + (
                    0.0 if independent or not a_data else float(a_data.get("seconds", 0.0))
                )
                records_by_key[key] = {
                    "draft": b_data,
                    "step": step,
                    "users": users,
                    "minutes": secs / 60.0,
                }
            elif a_data is not None:
                drafts_by_key[key] = a_data
                independent = it.get("mode") == "independent"
                step = "independent_A" if independent else "step1"
                records_by_key[key] = {
                    "draft": a_data,
                    "step": step,
                    "users": [job.a],
                    "minutes": float(a_data.get("seconds", 0.0)) / 60.0,
                }

        schema = pmeta["schema"]
        class_names = schema_class_names(schema)
        safe_slug = "".join(
            ch if ch.isalnum() or ch in ("-", "_") else "_"
            for ch in pmeta.get("name", pid)
        )[:40] or "annotra"

        if fmt == "rescuepair":
            data = export_rescuepair_json(pmeta["name"], pitems, records_by_key)
            return Response(
                data,
                media_type="application/json",
                headers={
                    "Content-Disposition": f'attachment; filename="{safe_slug}-rescuepair.json"'
                },
            )
        if fmt == "coco":
            data = export_coco(pmeta["name"], pitems, drafts_by_key, class_names, schema)
            return Response(
                data,
                media_type="application/json",
                headers={
                    "Content-Disposition": f'attachment; filename="{safe_slug}-coco.json"'
                },
            )
        if fmt == "yolo":
            data = export_yolo_zip(pmeta["name"], pitems, drafts_by_key, class_names, schema)
            return Response(
                data,
                media_type="application/zip",
                headers={
                    "Content-Disposition": f'attachment; filename="{safe_slug}-yolo.zip"'
                },
            )
        if fmt == "voc":
            data = export_voc_zip(pmeta["name"], pitems, drafts_by_key, class_names, schema)
            return Response(
                data,
                media_type="application/zip",
                headers={
                    "Content-Disposition": f'attachment; filename="{safe_slug}-voc.zip"'
                },
            )
        data = export_csv(pitems, drafts_by_key, class_names, schema)
        return Response(
            data,
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="{safe_slug}.csv"'
            },
        )

    @app.post("/api/projects/{project_id}/predictions")
    def import_predictions(project_id: str, body: Any = Body(...), _=manager):
        with db.begin() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            if pmeta.get("is_legacy"):
                raise HTTPException(
                    409,
                    "Dự án manifest mặc định chỉ đọc; hãy dùng dự án mới để nạp gợi ý AI trên web.",
                )
            valid_classes = set(schema_class_names(pmeta["schema"]))
            try:
                grouped = parse_predictions_payload(body, pitems, valid_classes)
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from None
            s = samples_table.c
            updated = 0
            total_boxes = 0
            for key, props in grouped.items():
                sample = dict(pitems[key])
                sample["proposals"] = props
                sample["mode"] = "assisted"
                sample["method"] = (
                    "pair" if pmeta["schema"].get("image_layout") == "pair" else "after_only"
                )
                sample["run"] = "web-imported-ai"
                conn.execute(
                    samples_table.update()
                    .where(s.project == pid, s.key == key)
                    .values(data=sample)
                )
                updated += 1
                total_boxes += len(props)
            log_project(
                conn,
                pid,
                "ai_import",
                {"name": f"{updated} mẫu ({total_boxes} khung)"},
            )
        return {"updated_samples": updated, "total_boxes": total_boxes}

    def _validate_webhook_url(url: str) -> str:
        parsed = urlparse(url.strip())
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise HTTPException(422, "Webhook URL phải bắt đầu bằng http:// hoặc https://")
        host = parsed.hostname
        try:
            infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
            for _, _, _, _, sockaddr in infos:
                ip = ipaddress.ip_address(sockaddr[0])
                if ip.is_link_local or ip.is_multicast:
                    raise HTTPException(422, "Địa chỉ Webhook không được phép")
        except socket.gaierror:
            raise HTTPException(422, "Không phân giải được tên miền Webhook") from None
        return url.strip()

    @app.post("/api/projects/{project_id}/predict/{key}")
    def run_ml_webhook(project_id: str, key: str, _=manager):
        with db.connect() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            if pmeta.get("is_legacy"):
                raise HTTPException(409, "Dự án mặc định không hỗ trợ ghi đè gợi ý qua Webhook.")
            if key not in pitems:
                raise HTTPException(404, "Không tìm thấy mẫu")
            url = (pmeta["schema"].get("ml_webhook_url") or "").strip()
            if not url:
                raise HTTPException(422, "Dự án chưa cấu hình ML Webhook URL.")
            safe_url = _validate_webhook_url(url)
            sample = pitems[key]
            encoded_images = {
                side: base64.b64encode(projects.store.image(info["sha256"])).decode("ascii")
                for side, info in sample["images"].items()
            }
            req_body = {
                "project_id": pid,
                "sample_id": key,
                "task_type": pmeta["schema"].get("task_type", "detection"),
                "classes": schema_class_names(pmeta["schema"]),
                "images_base64": encoded_images,
            }
        try:
            resp = httpx.post(safe_url, json=req_body, timeout=20.0)
            resp.raise_for_status()
            raw_preds = resp.json()
        except Exception as exc:
            raise HTTPException(502, f"Lỗi gọi ML Webhook: {exc}") from None

        with db.begin() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            valid_classes = set(schema_class_names(pmeta["schema"]))
            preds_list = (
                raw_preds
                if isinstance(raw_preds, list)
                else raw_preds.get("predictions", [])
            )
            tagged = [dict(r, sample_id=key) for r in preds_list if isinstance(r, dict)]
            grouped = parse_predictions_payload(tagged, pitems, valid_classes)
            props = grouped.get(key, [])
            sample = dict(pitems[key])
            sample["proposals"] = props
            sample["mode"] = "assisted"
            sample["method"] = (
                "pair" if pmeta["schema"].get("image_layout") == "pair" else "after_only"
            )
            sample["run"] = "ml-webhook"
            s = samples_table.c
            conn.execute(
                samples_table.update()
                .where(s.project == pid, s.key == key)
                .values(data=sample)
            )
        return {"sample_id": key, "boxes": len(props), "proposals": props}

    # --- Wave 3: Data Engine & ML Pro Endpoints ---

    def _latest_drafts_by_key(conn, pid: str) -> dict[str, dict[str, Any]]:
        e = events.c
        rows = conn.execute(
            sa.select(e.key, e.final, e.rev, e.data)
            .where(e.project == pid)
            .order_by(e.final.desc(), e.rev.desc())
        ).all()
        drafts: dict[str, dict[str, Any]] = {}
        for r in rows:
            if r.key not in drafts:
                drafts[r.key] = r.data or {}
        return drafts

    def _read_sample_image_bytes(pmeta: dict[str, Any], sample: dict[str, Any], side: str) -> bytes | None:
        info = (sample.get("images") or {}).get(side)
        if not info:
            return None
        try:
            if not pmeta.get("is_legacy", True):
                return projects.store.image(info["sha256"])
            if info.get("sha256") and hasattr(projects.store, "image"):
                try:
                    return projects.store.image(info["sha256"])
                except Exception:
                    pass
            if info.get("file"):
                from pathlib import Path
                p = Path("private/fixture") / info["file"]
                if p.is_file():
                    return p.read_bytes()
        except Exception:
            return None
        return None

    @app.get("/api/projects/{project_id}/health")
    def project_health(project_id: str, _=manager):
        with db.connect() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            drafts_by_key = _latest_drafts_by_key(conn, pid)

        quality_by_key: dict[str, dict[str, Any]] = {}
        for key, it in pitems.items():
            q = it.get("quality")
            if not q:
                imgs = it.get("images") or {}
                side = "after" if "after" in imgs else next(iter(imgs), "real")
                raw = _read_sample_image_bytes(pmeta, it, side)
                if raw:
                    try:
                        q = compute_image_quality(raw)
                    except Exception:
                        q = None
            if q:
                quality_by_key[key] = q
        return compute_dataset_health(pmeta, pitems, drafts_by_key, quality_by_key)

    @app.get("/api/projects/{project_id}/export-split")
    def export_project_split(
        project_id: str,
        format: str = Query(default="yolo"),
        train: float = Query(default=0.7, ge=0.0, le=1.0),
        val: float = Query(default=0.2, ge=0.0, le=1.0),
        test: float = Query(default=0.1, ge=0.0, le=1.0),
        group_by: str = Query(default="none"),
        seed: int = Query(default=42, ge=0, le=999999),
        _=manager,
    ):
        fmt = format.lower().strip()
        if fmt not in ("yolo", "coco"):
            raise HTTPException(422, "Định dạng chia tập hỗ trợ: yolo hoặc coco")
        if group_by not in ("none", "prefix", "folder"):
            raise HTTPException(422, "group_by phải là none, prefix hoặc folder")
        with db.connect() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            drafts_by_key = _latest_drafts_by_key(conn, pid)
        data = export_split_zip(
            pmeta["name"],
            pmeta["schema"],
            pitems,
            drafts_by_key,
            fmt=fmt,
            train_ratio=train,
            val_ratio=val,
            test_ratio=test,
            group_by=group_by,
            seed=seed,
        )
        safe_slug = "".join(
            ch if ch.isalnum() or ch in "-_" else "_" for ch in pmeta["name"]
        ).strip("_") or pid
        return Response(
            data,
            media_type="application/zip",
            headers={
                "Content-Disposition": f'attachment; filename="{safe_slug}_{fmt}_split.zip"'
            },
        )

    @app.get("/api/projects/{project_id}/snapshots")
    def list_project_snapshots(project_id: str, _=manager):
        with db.connect() as conn:
            pid, _, _ = projects.resolve(conn, project_id)
            return projects.list_snapshots(conn, pid)

    @app.post("/api/projects/{project_id}/snapshots")
    def create_project_snapshot(
        project_id: str, body: SnapshotCreate, u=auth, _=manager
    ):
        with db.begin() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            drafts_by_key = _latest_drafts_by_key(conn, pid)
            tag_info = projects.list_project_tags(conn, pid)
            splits = compute_group_split(
                list(pitems.keys()),
                train_ratio=body.train_ratio,
                val_ratio=body.val_ratio,
                test_ratio=body.test_ratio,
                group_by=body.group_by,
                seed=body.seed,
            )
            split_lookup = {
                key: sname for sname, keys in splits.items() for key in keys
            }
            frozen_samples = []
            total_boxes = 0
            for key, it in pitems.items():
                draft = drafts_by_key.get(key) or {}
                active_boxes = [
                    b
                    for b in draft.get("boxes", [])
                    if b.get("decision") != "rejected" and b.get("valid") != "false"
                ]
                total_boxes += len(active_boxes)
                frozen_samples.append(
                    {
                        "id": key,
                        "split": split_lookup.get(key, "train"),
                        "images": {
                            side: {
                                "sha256": info.get("sha256", ""),
                                "size": info.get("size", [1, 1]),
                                "filename": info.get("filename", f"{key}_{side}.png"),
                            }
                            for side, info in (it.get("images") or {}).items()
                        },
                        "boxes": active_boxes,
                        "labels": draft.get("labels", []),
                        "tags": tag_info["by_sample"].get(key, []),
                    }
                )
            split_config = {
                "train_ratio": body.train_ratio,
                "val_ratio": body.val_ratio,
                "test_ratio": body.test_ratio,
                "group_by": body.group_by,
                "seed": body.seed,
                "counts": {k: len(v) for k, v in splits.items()},
            }
            manifest = {
                "project": pid,
                "project_name": pmeta["name"],
                "schema": pmeta["schema"],
                "split_config": split_config,
                "samples": frozen_samples,
            }
            snap = projects.create_snapshot(
                conn,
                pid,
                name=body.name,
                notes=body.notes,
                created_by=u,
                split_config=split_config,
                manifest=manifest,
                sample_count=len(frozen_samples),
                box_count=total_boxes,
            )
            log_project(conn, pid, "snapshot_create", {"id": snap["id"], "name": snap["name"]})
        return snap

    @app.get("/api/projects/{project_id}/snapshots/{snap_id}/export")
    def export_project_snapshot(
        project_id: str,
        snap_id: str,
        format: str = Query(default="json"),
        _=manager,
    ):
        fmt = format.lower().strip()
        if fmt not in ("json", "yolo", "coco"):
            raise HTTPException(422, "Định dạng snapshot hỗ trợ: json, yolo, coco")
        with db.connect() as conn:
            pid, _, _ = projects.resolve(conn, project_id)
            snap = projects.get_snapshot(conn, pid, snap_id)

        manifest = snap["manifest"]
        safe_slug = "".join(
            ch if ch.isalnum() or ch in "-_" else "_" for ch in snap["name"]
        ).strip("_") or snap_id

        if fmt == "json":
            return Response(
                json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"),
                media_type="application/json",
                headers={
                    "Content-Disposition": f'attachment; filename="{safe_slug}_manifest.json"'
                },
            )

        # Reconstruct pitems & drafts from immutable snapshot manifest
        snap_items = {
            s["id"]: {"id": s["id"], "images": s["images"]}
            for s in manifest.get("samples", [])
        }
        snap_drafts = {
            s["id"]: {"boxes": s.get("boxes", []), "labels": s.get("labels", [])}
            for s in manifest.get("samples", [])
        }
        sc = manifest.get("split_config") or {}
        data = export_split_zip(
            snap["name"],
            manifest["schema"],
            snap_items,
            snap_drafts,
            fmt=fmt,
            train_ratio=float(sc.get("train_ratio", 0.7)),
            val_ratio=float(sc.get("val_ratio", 0.2)),
            test_ratio=float(sc.get("test_ratio", 0.1)),
            group_by=str(sc.get("group_by", "none")),
            seed=int(sc.get("seed", 42)),
        )
        return Response(
            data,
            media_type="application/zip",
            headers={
                "Content-Disposition": f'attachment; filename="{safe_slug}_{fmt}.zip"'
            },
        )

    @app.delete("/api/projects/{project_id}/snapshots/{snap_id}")
    def delete_project_snapshot(project_id: str, snap_id: str, _=manager):
        with db.begin() as conn:
            pid, _, _ = projects.resolve(conn, project_id)
            res = projects.delete_snapshot(conn, pid, snap_id)
            log_project(conn, pid, "snapshot_delete", {"id": snap_id})
        return res

    @app.post("/api/projects/{project_id}/import-annotations")
    async def import_existing_annotations(
        project_id: str,
        file: UploadFile = File(...),
        _=manager,
    ):
        raw = await file.read()
        fname = (file.filename or "").lower()
        with db.begin() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            try:
                if fname.endswith(".zip"):
                    grouped = parse_yolo_zip_annotations(raw, pitems, pmeta["schema"])
                else:
                    parsed_json = json.loads(raw.decode("utf-8"))
                    grouped = parse_coco_annotations(parsed_json, pitems, pmeta["schema"])
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from None
            except Exception as exc:
                raise HTTPException(422, f"Không thể đọc tệp nhãn: {exc}") from None

            e, j = events.c, jobs.c
            updated_samples = 0
            total_boxes = 0
            now = time.time()
            for key, boxes in grouped.items():
                if not boxes:
                    continue
                if not conn.scalar(
                    sa.select(j.key).where(j.project == pid, j.key == key)
                ):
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
                prev_rev = conn.scalar(
                    sa.select(sa.func.max(e.rev)).where(
                        e.project == pid, e.key == key, e.actor == "admin"
                    )
                ) or 0
                draft_obj = Draft(boxes=boxes).model_dump(mode="json")
                conn.execute(
                    events.insert().values(
                        project=pid,
                        key=key,
                        actor="admin",
                        rev=int(prev_rev) + 1,
                        at=now,
                        data=draft_obj,
                        final=False,
                    )
                )
                updated_samples += 1
                total_boxes += len(boxes)
            log_project(
                conn,
                pid,
                "annotations_import",
                {"file": fname, "samples": updated_samples, "boxes": total_boxes},
            )
        return {
            "imported_samples": updated_samples,
            "imported_boxes": total_boxes,
            "keys": sorted(grouped.keys()),
        }

    @app.post("/api/projects/{project_id}/batch-prelabel")
    def batch_prelabel_samples(
        project_id: str, body: BatchPrelabelRequest, _=manager
    ):
        with db.connect() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            if pmeta.get("is_legacy"):
                raise HTTPException(409, "Dự án mặc định không hỗ trợ chạy AI gán hàng loạt.")
            url = (pmeta["schema"].get("ml_webhook_url") or "").strip()
            if not url:
                raise HTTPException(
                    422,
                    "Dự án chưa cấu hình ML Webhook URL. Hãy nhập URL model trong Cài đặt / Xuất & AI trước.",
                )
            safe_url = _validate_webhook_url(url)
            drafts_by_key = _latest_drafts_by_key(conn, pid)

            target_keys = body.keys or list(pitems.keys())
            if body.only_unlabeled and not body.keys:
                target_keys = [
                    k
                    for k in target_keys
                    if not (drafts_by_key.get(k) or {}).get("boxes")
                ]
            target_keys = [k for k in target_keys if k in pitems][:50]

            requests_payloads = []
            for key in target_keys:
                sample = pitems[key]
                encoded = {
                    side: base64.b64encode(projects.store.image(info["sha256"])).decode("ascii")
                    for side, info in sample["images"].items()
                }
                requests_payloads.append(
                    (
                        key,
                        {
                            "project_id": pid,
                            "sample_id": key,
                            "task_type": pmeta["schema"].get("task_type", "detection"),
                            "classes": schema_class_names(pmeta["schema"]),
                            "images_base64": encoded,
                        },
                    )
                )

        succeeded: list[dict[str, Any]] = []
        failed: list[dict[str, str]] = []
        results_by_key: dict[str, list[dict[str, Any]]] = {}

        for key, req_body in requests_payloads:
            try:
                resp = httpx.post(safe_url, json=req_body, timeout=20.0)
                resp.raise_for_status()
                raw_preds = resp.json()
                preds_list = (
                    raw_preds
                    if isinstance(raw_preds, list)
                    else raw_preds.get("predictions", [])
                )
                results_by_key[key] = [
                    dict(r, sample_id=key) for r in preds_list if isinstance(r, dict)
                ]
            except Exception as exc:
                failed.append({"id": key, "error": str(exc)})

        if results_by_key:
            with db.begin() as conn:
                pid, pmeta, pitems = projects.resolve(conn, project_id)
                valid_classes = set(schema_class_names(pmeta["schema"]))
                s = samples_table.c
                for key, tagged in results_by_key.items():
                    grouped = parse_predictions_payload(tagged, pitems, valid_classes)
                    props = grouped.get(key, [])
                    sample = dict(pitems[key])
                    sample["proposals"] = props
                    sample["mode"] = "assisted"
                    sample["method"] = (
                        "pair" if pmeta["schema"].get("image_layout") == "pair" else "after_only"
                    )
                    sample["run"] = "batch-ml-webhook"
                    conn.execute(
                        samples_table.update()
                        .where(s.project == pid, s.key == key)
                        .values(data=sample)
                    )
                    succeeded.append({"id": key, "boxes": len(props)})
                log_project(
                    conn,
                    pid,
                    "batch_prelabel",
                    {"succeeded": len(succeeded), "failed": len(failed)},
                )

        return {
            "processed": len(target_keys),
            "succeeded": succeeded,
            "failed": failed,
        }

    @app.post("/api/projects/{project_id}/sam-segment/{key}")
    def sam_interactive_segment(
        project_id: str, key: str, body: SamSegmentRequest, u=auth
    ):
        with db.connect() as conn:
            pid, pmeta, sample = _assert_sample_access(conn, project_id, key, u)
            raw = _read_sample_image_bytes(pmeta, sample, body.side)
            if not raw:
                raise HTTPException(404, "Không tìm thấy tệp ảnh để phân đoạn")
            w, h = sample["images"][body.side]["size"]

        # Local color-similarity region grow + contour tracing (dense polygon ready for RDP slider)
        points = local_sam_segment(raw, body.x, body.y, color_tol=body.tolerance)
        return {
            "sample_id": key,
            "side": body.side,
            "size": [w, h],
            "points": points,
            "raw_vertices": len(points),
            "engine": "local-contour",
        }

    @app.post("/api/projects/{project_id}/error-analysis")
    def run_error_analysis(
        project_id: str, body: ErrorAnalysisRequest, _=manager
    ):
        with db.connect() as conn:
            pid, pmeta, pitems = projects.resolve(conn, project_id)
            drafts_by_key = _latest_drafts_by_key(conn, pid)

        valid_classes = set(schema_class_names(pmeta["schema"]))
        if body.predictions is not None:
            try:
                pred_by_key = parse_predictions_payload(
                    body.predictions, pitems, valid_classes
                )
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from None
        else:
            pred_by_key = {
                key: list(it.get("proposals") or [])
                for key, it in pitems.items()
                if it.get("proposals")
            }

        return compute_error_analysis(
            pitems,
            drafts_by_key,
            pred_by_key,
            iou_thresh=body.iou_thresh,
            conf_thresh=body.conf_thresh,
        )

    @app.get("/api/tokens")
    def list_my_api_tokens(u=auth):
        with db.connect() as conn:
            return projects.list_api_tokens(conn, u)

    @app.post("/api/tokens")
    def create_my_api_token(body: ApiTokenCreate, u=auth):
        with db.begin() as conn:
            created = projects.create_api_token(conn, u, body.name, body.scope)
        return created

    @app.delete("/api/tokens/{token_id}")
    def revoke_my_api_token(token_id: str, u=auth):
        with db.begin() as conn:
            return projects.delete_api_token(
                conn, token_id, u, is_admin=(u == "admin")
            )
