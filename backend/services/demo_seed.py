"""Self-contained synthetic Demo Sandbox seeder (3 sample CV projects, zero external files)."""

from __future__ import annotations

import io
import secrets
import time
from typing import Any

import sqlalchemy as sa
from PIL import Image, ImageDraw

from backend.services.projects import projects_table, samples_table


def _draw_scene(
    size: tuple[int, int],
    bg: tuple[int, int, int],
    shapes: list[tuple[str, tuple[int, int, int, int], tuple[int, int, int]]],
) -> bytes:
    img = Image.new("RGB", size, bg)
    draw = ImageDraw.Draw(img)
    w, h = size
    # Subtle grid lines for visual realism
    grid_col = tuple(min(255, c + 14) for c in bg)
    for x in range(0, w, 64):
        draw.line([(x, 0), (x, h)], fill=grid_col, width=1)
    for y in range(0, h, 64):
        draw.line([(0, y), (w, y)], fill=grid_col, width=1)
    for kind, box, fill in shapes:
        outline = (245, 248, 252)
        if kind == "ellipse":
            draw.ellipse(box, fill=fill, outline=outline, width=2)
        elif kind == "polygon":
            x1, y1, x2, y2 = box
            mx = (x1 + x2) // 2
            draw.polygon([(mx, y1), (x2, y2), (x1, y2)], fill=fill, outline=outline)
        else:
            draw.rounded_rectangle(box, radius=6, fill=fill, outline=outline, width=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def ensure_demo_sandbox(
    db,
    projects,
    accounts,
    jobs,
    ph,
    *,
    admin_password: str | None = None,
) -> dict[str, Any]:
    """Idempotently seed demo user + 3 showcase projects (Detection, Polygon, Before/After)."""
    m = accounts.c
    p = projects_table.c
    j = jobs.c
    s = samples_table.c

    with db.begin() as conn:
        if not conn.scalar(sa.select(m.name).where(m.name == "admin")):
            conn.execute(
                accounts.insert().values(
                    name="admin",
                    password=ph.hash(admin_password or secrets.token_urlsafe(24)),
                    role="admin",
                    active=True,
                )
            )
        if not conn.scalar(sa.select(m.name).where(m.name == "demo")):
            conn.execute(
                accounts.insert().values(
                    name="demo",
                    password=ph.hash(secrets.token_urlsafe(24)),
                    role="both",
                    active=True,
                )
            )

    created_ids: list[str] = []

    def _find_by_name(name: str) -> str | None:
        with db.connect() as conn:
            return conn.scalar(sa.select(p.id).where(p.name == name))

    def _assign_all(pid: str, keys: list[str]):
        with db.begin() as conn:
            for key in keys:
                exists = conn.scalar(
                    sa.select(j.key).where(j.project == pid, j.key == key)
                )
                if not exists:
                    conn.execute(
                        jobs.insert().values(
                            project=pid,
                            key=key,
                            a="demo",
                            b="",
                            started=False,
                            version=1,
                        )
                    )

    # 1. Demo · Object Detection (with pre-loaded AI predictions + confidence)
    det_name = "Demo · Object Detection"
    det_id = _find_by_name(det_name)
    if not det_id:
        with db.begin() as conn:
            proj = projects.create_project(
                conn,
                name=det_name,
                description="Single-image Object Detection with AI pre-annotations & confidence slider.",
                template="object_detection",
                workflow="single",
            )
            det_id = proj["id"]
            det_files = [
                (
                    "street_01.png",
                    _draw_scene(
                        (640, 420),
                        (44, 58, 78),
                        [
                            ("rect", (80, 170, 250, 270), (240, 180, 41)),
                            ("ellipse", (380, 120, 460, 280), (46, 196, 182)),
                            ("rect", (490, 240, 600, 350), (78, 168, 222)),
                        ],
                    ),
                ),
                (
                    "street_02.png",
                    _draw_scene(
                        (640, 420),
                        (52, 66, 84),
                        [
                            ("rect", (140, 110, 330, 220), (240, 180, 41)),
                            ("ellipse", (420, 210, 520, 350), (46, 196, 182)),
                        ],
                    ),
                ),
            ]
            res = projects.add_uploaded_samples(conn, det_id, det_files)
            # Attach realistic AI proposals with confidence scores to street_01
            row = conn.execute(
                sa.select(s.data).where(s.project == det_id, s.key == "street_01")
            ).first()
            if row:
                sample = dict(row[0])
                sample["mode"] = "assisted"
                sample["method"] = "after_only"
                sample["run"] = "demo-ai-v1"
                sample["proposals"] = [
                    {
                        "side": "real",
                        "cls": "vehicle",
                        "xy": [80, 170, 250, 270],
                        "shape": "bbox",
                        "confidence": 0.93,
                    },
                    {
                        "side": "real",
                        "cls": "person",
                        "xy": [380, 120, 460, 280],
                        "shape": "bbox",
                        "confidence": 0.87,
                    },
                    {
                        "side": "real",
                        "cls": "object",
                        "xy": [490, 240, 600, 350],
                        "shape": "bbox",
                        "confidence": 0.54,
                    },
                ]
                conn.execute(
                    samples_table.update()
                    .where(s.project == det_id, s.key == "street_01")
                    .values(data=sample)
                )
        _assign_all(det_id, res["keys"])
        created_ids.append(det_id)

    # 2. Demo · Polygon Segmentation
    poly_name = "Demo · Polygon Segmentation"
    poly_id = _find_by_name(poly_name)
    if not poly_id:
        with db.begin() as conn:
            proj = projects.create_project(
                conn,
                name=poly_name,
                description="Trace multi-vertex polygons for Instance Segmentation & YOLO-Seg / COCO export.",
                template="instance_segmentation",
                workflow="single",
            )
            poly_id = proj["id"]
            poly_files = [
                (
                    "parcel_01.png",
                    _draw_scene(
                        (640, 420),
                        (42, 74, 62),
                        [
                            ("polygon", (110, 70, 320, 290), (167, 139, 250)),
                            ("polygon", (370, 140, 560, 340), (46, 196, 182)),
                        ],
                    ),
                ),
            ]
            res = projects.add_uploaded_samples(conn, poly_id, poly_files)
        _assign_all(poly_id, res["keys"])
        created_ids.append(poly_id)

    # 3. Demo · Before/After Change Detection
    pair_name = "Demo · Before/After Change"
    pair_id = _find_by_name(pair_name)
    if not pair_id:
        with db.begin() as conn:
            proj = projects.create_project(
                conn,
                name=pair_name,
                description="Compare Before/After pairs with Side-by-Side, Slider, and Flicker modes.",
                template="pair_change_detection",
                workflow="single",
            )
            pair_id = proj["id"]
            base_shapes = [
                ("rect", (70, 90, 210, 190), (100, 116, 139)),
                ("rect", (410, 250, 560, 350), (100, 116, 139)),
            ]
            after_shapes = base_shapes + [
                ("rect", (260, 140, 390, 240), (244, 104, 115)),
                ("ellipse", (120, 270, 210, 360), (240, 180, 41)),
            ]
            pair_files = [
                ("site_01_before.png", _draw_scene((640, 420), (38, 60, 52), base_shapes)),
                ("site_01_after.png", _draw_scene((640, 420), (38, 60, 52), after_shapes)),
            ]
            res = projects.add_uploaded_samples(conn, pair_id, pair_files)
        _assign_all(pair_id, res["keys"])
        created_ids.append(pair_id)

    return {
        "seeded_at": time.time(),
        "created_projects": created_ids,
        "projects": [det_id, poly_id, pair_id],
    }
