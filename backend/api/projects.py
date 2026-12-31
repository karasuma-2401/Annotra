"""Multi-project CRUD, built-in templates, and web dataset upload API."""

from __future__ import annotations

from typing import Any

from fastapi import File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from backend.domain.schema import TEMPLATES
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


def register_projects(app, db, projects, auth, manager, jobs, events, audit, log_project):
    @app.get("/api/templates")
    def list_templates(_=auth):
        return list(TEMPLATES.values())

    @app.get("/api/projects")
    def list_projects(u=auth):
        with db.connect() as conn:
            return projects.list_projects(conn, u, jobs, events, current)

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
    def delete_project(project_id: str, _=manager):
        with db.begin() as conn:
            projects.delete_project(conn, project_id, jobs, events, audit)
        return True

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
