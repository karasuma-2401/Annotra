"""Schema-driven project templates and dynamic validation for multi-task CV annotation."""

from __future__ import annotations

import re
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from backend.domain.model import classes as legacy_classes
from backend.domain.model import geometry

DEFAULT_COLORS = [
    "#f0b429",
    "#2ec4b6",
    "#a78bfa",
    "#f46873",
    "#4ea8de",
    "#34d399",
    "#fb923c",
    "#ec4899",
    "#84cc16",
    "#06b6d4",
    "#e879f9",
    "#facc15",
    "#6366f1",
    "#14b8a6",
    "#ef4444",
    "#8b5cf6",
]

TaskType = Literal[
    "detection",
    "classification",
    "pair_detection",
    "segmentation",
    "obb",
    "keypoint",
]
ImageLayout = Literal["single", "pair"]
WorkflowType = Literal["single", "two_step", "consensus"]
AttributeType = Literal["select", "boolean", "text"]


class ClassDef(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=64, pattern=r"^[^\s/][^/]{0,63}$")
    color: str = Field(default="#f0b429", pattern=r"^#[0-9a-fA-F]{6}$")


class AttributeDef(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=1, max_length=48, pattern=r"^[a-zA-Z][a-zA-Z0-9_-]{0,47}$")
    label: str = Field(min_length=1, max_length=80)
    type: AttributeType = "select"
    options: list[str] = Field(default_factory=list, max_length=40)
    required: bool = False
    applies_to_side: Literal["all", "before", "after"] = "all"


class ProjectSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")
    template: Literal[
        "object_detection",
        "image_classification",
        "pair_change_detection",
        "instance_segmentation",
        "oriented_detection",
        "keypoint_detection",
        "rescuepair_audit",
    ] = "object_detection"
    task_type: TaskType = "detection"
    image_layout: ImageLayout = "single"
    multi_label: bool = False
    classes: list[ClassDef] = Field(min_length=1, max_length=64)
    object_attributes: list[AttributeDef] = Field(default_factory=list, max_length=20)
    sample_attributes: list[AttributeDef] = Field(default_factory=list, max_length=20)
    require_scan: bool = False
    require_step2_reason: bool = False
    ml_webhook_url: str = Field(default="", max_length=512)
    guidelines: str = Field(default="", max_length=20000)


TEMPLATES: dict[str, dict[str, Any]] = {
    "object_detection": {
        "id": "object_detection",
        "name_vi": "Phát hiện đối tượng (Object Detection)",
        "name_en": "Object Detection",
        "description_vi": "Vẽ bounding box trên ảnh đơn với danh sách lớp và thuộc tính tùy chỉnh.",
        "description_en": "Draw bounding boxes on single images with custom classes and attributes.",
        "default_workflow": "single",
        "schema": {
            "template": "object_detection",
            "task_type": "detection",
            "image_layout": "single",
            "multi_label": False,
            "classes": [
                {"name": "person", "color": "#f0b429"},
                {"name": "vehicle", "color": "#2ec4b6"},
                {"name": "object", "color": "#4ea8de"},
            ],
            "object_attributes": [],
            "sample_attributes": [],
            "require_scan": False,
            "require_step2_reason": False,
        },
    },
    "image_classification": {
        "id": "image_classification",
        "name_vi": "Phân loại ảnh (Classification)",
        "name_en": "Image Classification",
        "description_vi": "Gán nhãn đơn hoặc đa nhãn nhanh bằng phím số cho từng ảnh, không cần vẽ khung.",
        "description_en": "Fast single-label or multi-label image tagging with number hotkeys.",
        "default_workflow": "single",
        "schema": {
            "template": "image_classification",
            "task_type": "classification",
            "image_layout": "single",
            "multi_label": False,
            "classes": [
                {"name": "positive", "color": "#2ec4b6"},
                {"name": "negative", "color": "#f46873"},
                {"name": "uncertain", "color": "#f0b429"},
            ],
            "object_attributes": [],
            "sample_attributes": [],
            "require_scan": False,
            "require_step2_reason": False,
        },
    },
    "pair_change_detection": {
        "id": "pair_change_detection",
        "name_vi": "So sánh cặp ảnh (Before / After)",
        "name_en": "Pair Comparison & Change Detection",
        "description_vi": "Đối chiếu song song hai ảnh Trước/Sau để gán đối tượng thay đổi hoặc thêm mới.",
        "description_en": "Compare Before/After image pairs side-by-side for change or edit detection.",
        "default_workflow": "two_step",
        "schema": {
            "template": "pair_change_detection",
            "task_type": "pair_detection",
            "image_layout": "pair",
            "multi_label": False,
            "classes": [
                {"name": "added_object", "color": "#2ec4b6"},
                {"name": "changed_region", "color": "#f0b429"},
                {"name": "removed_object", "color": "#f46873"},
            ],
            "object_attributes": [
                {
                    "key": "change_type",
                    "label": "Loại thay đổi",
                    "type": "select",
                    "options": ["added", "modified", "existing"],
                    "required": False,
                    "applies_to_side": "after",
                }
            ],
            "sample_attributes": [
                {
                    "key": "pair_quality",
                    "label": "Chất lượng cặp ảnh",
                    "type": "select",
                    "options": ["good", "minor_issue", "corrupted"],
                    "required": False,
                    "applies_to_side": "all",
                }
            ],
            "require_scan": False,
            "require_step2_reason": False,
        },
    },
    "instance_segmentation": {
        "id": "instance_segmentation",
        "name_vi": "Phân đoạn đa giác (Polygon Segmentation)",
        "name_en": "Instance Segmentation (Polygon)",
        "description_vi": "Vẽ đa giác (Polygon) bám sát biên đối tượng cho bài toán phân đoạn ảnh.",
        "description_en": "Trace precise polygons around objects for instance segmentation.",
        "default_workflow": "single",
        "schema": {
            "template": "instance_segmentation",
            "task_type": "segmentation",
            "image_layout": "single",
            "multi_label": False,
            "classes": [
                {"name": "object", "color": "#2ec4b6"},
                {"name": "region", "color": "#a78bfa"},
                {"name": "defect", "color": "#f46873"},
            ],
            "object_attributes": [],
            "sample_attributes": [],
            "require_scan": False,
            "require_step2_reason": False,
            "ml_webhook_url": "",
        },
    },
    "oriented_detection": {
        "id": "oriented_detection",
        "name_vi": "Khung xoay (Oriented Bounding Box / OBB)",
        "name_en": "Oriented Bounding Box (OBB)",
        "description_vi": "Vẽ hộp chữ nhật có góc xoay — lý tưởng cho ảnh UAV, vệ tinh, phương tiện và tài liệu.",
        "description_en": "Draw rotated bounding boxes — ideal for aerial/UAV, satellite, and document datasets.",
        "default_workflow": "single",
        "schema": {
            "template": "oriented_detection",
            "task_type": "obb",
            "image_layout": "single",
            "multi_label": False,
            "classes": [
                {"name": "vehicle", "color": "#4ea8de"},
                {"name": "ship", "color": "#2ec4b6"},
                {"name": "aircraft", "color": "#f0b429"},
            ],
            "object_attributes": [],
            "sample_attributes": [],
            "require_scan": False,
            "require_step2_reason": False,
            "ml_webhook_url": "",
        },
    },
    "keypoint_detection": {
        "id": "keypoint_detection",
        "name_vi": "Điểm mốc (Keypoints / Landmarks)",
        "name_en": "Keypoints & Landmarks",
        "description_vi": "Chấm điểm mốc chính xác cho pose, đếm đối tượng hoặc điểm đặc trưng y tế.",
        "description_en": "Place precise point landmarks for pose estimation, counting, or medical markers.",
        "default_workflow": "single",
        "schema": {
            "template": "keypoint_detection",
            "task_type": "keypoint",
            "image_layout": "single",
            "multi_label": False,
            "classes": [
                {"name": "landmark_a", "color": "#f0b429"},
                {"name": "landmark_b", "color": "#2ec4b6"},
                {"name": "center", "color": "#f46873"},
            ],
            "object_attributes": [],
            "sample_attributes": [],
            "require_scan": False,
            "require_step2_reason": False,
            "ml_webhook_url": "",
        },
    },
    "rescuepair_audit": {
        "id": "rescuepair_audit",
        "name_vi": "RescuePair Research Audit",
        "name_en": "RescuePair Research Audit",
        "description_vi": "Mẫu chuẩn nghiên cứu RescuePair (5 lớp cứu hộ, đối chiếu Before/After, quy trình 2 bước).",
        "description_en": "RescuePair research preset (5 rescue classes, Before/After matching, 2-step QA).",
        "default_workflow": "two_step",
        "schema": {
            "template": "rescuepair_audit",
            "task_type": "pair_detection",
            "image_layout": "pair",
            "multi_label": False,
            "classes": [
                {"name": "rescue_personnel", "color": "#f0b429"},
                {"name": "rescue_boat", "color": "#2ec4b6"},
                {"name": "helicopter", "color": "#a78bfa"},
                {"name": "ambulance", "color": "#f46873"},
                {"name": "emergency_vehicle", "color": "#4ea8de"},
            ],
            "object_attributes": [],
            "sample_attributes": [],
            "require_scan": True,
            "require_step2_reason": True,
        },
    },
}


def legacy_project_schema(ontology: str = "v2.1", has_real: bool = False) -> dict[str, Any]:
    names = legacy_classes(ontology)
    return {
        "template": "rescuepair_audit",
        "task_type": "detection" if has_real else "pair_detection",
        "image_layout": "single" if has_real else "pair",
        "multi_label": False,
        "classes": [
            {"name": n, "color": DEFAULT_COLORS[i % len(DEFAULT_COLORS)]}
            for i, n in enumerate(names)
        ],
        "object_attributes": [],
        "sample_attributes": [],
        "require_scan": True,
        "require_step2_reason": True,
        "guidelines": "",
    }


def validate_schema(raw: dict[str, Any]) -> dict[str, Any]:
    parsed = ProjectSchema.model_validate(raw)
    seen_cls = set()
    for c in parsed.classes:
        if c.name in seen_cls:
            raise ValueError(f"Duplicate class: {c.name}")
        seen_cls.add(c.name)
    for group in (parsed.object_attributes, parsed.sample_attributes):
        seen_keys = set()
        for attr in group:
            if attr.key in seen_keys:
                raise ValueError(f"Duplicate attribute key: {attr.key}")
            seen_keys.add(attr.key)
            if attr.type == "select" and not attr.options:
                raise ValueError(f"Select attribute '{attr.key}' requires options")
    return parsed.model_dump(mode="json")


def schema_class_names(schema: dict[str, Any]) -> list[str]:
    return [c["name"] for c in schema.get("classes", [])]


def slugify_sample_id(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_.-]+", "_", raw.strip()).strip("._-")
    return cleaned[:100] or "sample"


def check_dynamic(d, item: dict[str, Any], schema: dict[str, Any], review: bool, submit: bool):
    def require(ok: bool, msg: str):
        if not ok:
            raise HTTPException(422, msg)

    valid_classes = set(schema_class_names(schema))
    task_type = schema.get("task_type", "detection")

    if task_type == "classification":
        seen_labels = set()
        for label in d.labels:
            require(label in valid_classes and label not in seen_labels, "Nhãn phân loại không hợp lệ")
            seen_labels.add(label)
        if not schema.get("multi_label", False):
            require(len(d.labels) <= 1, "Dự án này chỉ cho phép chọn 1 nhãn")
        if submit:
            require(len(d.labels) >= 1, "Cần chọn ít nhất một nhãn phân loại")
    else:
        seen = set()
        sources = set()
        props = item.get("proposals", [])
        obj_attrs = schema.get("object_attributes", [])
        for b in d.boxes:
            require(b.id.startswith(b.side + "-") and b.id not in seen, "ID không hợp lệ")
            seen.add(b.id)
            require(
                b.cls in valid_classes and b.side in item["images"],
                "Lớp hoặc ảnh không hợp lệ",
            )
            w, h = item["images"][b.side]["size"]
            if b.shape == "polygon":
                require(len(b.points) >= 3, "Đa giác cần tối thiểu 3 đỉnh")
                require(
                    all(0 <= px <= w and 0 <= py <= h for px, py in b.points),
                    "Đỉnh đa giác vượt ngoài kích thước ảnh",
                )
            elif b.shape == "keypoint":
                pts = b.points or [((b.xy[0] + b.xy[2]) / 2, (b.xy[1] + b.xy[3]) / 2)]
                require(
                    len(pts) >= 1 and all(0 <= px <= w and 0 <= py <= h for px, py in pts),
                    "Điểm mốc vượt ngoài kích thước ảnh",
                )
            else:
                require(geometry(b.model_dump(), item), "Tọa độ khung không hợp lệ")
            if b.source is None:
                require(b.decision == "manual", "Sai nguồn")
            else:
                require(
                    0 <= b.source < len(props)
                    and b.source not in sources
                    and b.decision != "manual",
                    "Sai gợi ý",
                )
                sources.add(b.source)
                p = props[b.source]
                require(b.side == p["side"], "Sai ảnh")
                if b.decision == "accepted":
                    require(b.cls == p["cls"] and list(b.xy) == p["xy"], "Khung đã thay đổi")
            if not submit or b.decision == "rejected":
                continue
            require(b.decision != "pending", "Còn gợi ý chưa duyệt")
            for attr in obj_attrs:
                side_rule = attr.get("applies_to_side", "all")
                if side_rule != "all" and b.side != side_rule:
                    continue
                val = b.attrs.get(attr["key"])
                if attr.get("required"):
                    if attr["type"] == "boolean":
                        require(isinstance(val, bool), f"Thiếu thuộc tính: {attr['label']}")
                    else:
                        require(bool(str(val or "").strip()), f"Thiếu thuộc tính: {attr['label']}")
                if val not in (None, "") and attr["type"] == "select":
                    require(val in attr.get("options", []), f"Giá trị không hợp lệ: {attr['label']}")
        require(len(sources) == len(props), "Thiếu quyết định cho gợi ý")

    if submit:
        if schema.get("require_scan"):
            require(d.scanned, "Cần rà toàn ảnh")
        for attr in schema.get("sample_attributes", []):
            val = d.attrs.get(attr["key"])
            if attr.get("required"):
                if attr["type"] == "boolean":
                    require(isinstance(val, bool), f"Thiếu thuộc tính mẫu: {attr['label']}")
                else:
                    require(bool(str(val or "").strip()), f"Thiếu thuộc tính mẫu: {attr['label']}")
            if val not in (None, "") and attr["type"] == "select":
                require(val in attr.get("options", []), f"Giá trị không hợp lệ: {attr['label']}")
        if review and schema.get("require_step2_reason"):
            require(d.reason.strip(), "Ghi kết luận bước 2")


def render_dynamic(
    item: dict[str, Any],
    d,
    step: str,
    users: list[str],
    minutes: float,
    schema: dict[str, Any],
) -> dict[str, Any]:
    task_type = schema.get("task_type", "detection")
    is_pair = schema.get("image_layout") == "pair"
    out: dict[str, Any] = {
        "pair_id" if is_pair else "image_id": item["id"],
        "template": schema.get("template", "object_detection"),
        "annotation": {
            "step": step,
            "annotators": users,
            "minutes_spent": round(minutes, 3),
        },
        "attributes": dict(d.attrs),
        "notes": d.notes,
    }
    if task_type == "classification":
        out["labels"] = list(d.labels)
        return out

    if is_pair:
        out["before_objects"] = []
        out["after_objects"] = []
    else:
        out["objects"] = []

    for b in d.boxes:
        if b.decision == "rejected":
            continue
        obj: dict[str, Any] = {
            "object_id": b.id,
            "class_name": b.cls,
            "shape": b.shape,
            "bbox_xyxy": list(b.xy),
            "attributes": dict(b.attrs),
            "notes": b.notes,
        }
        if b.shape in ("polygon", "keypoint") and b.points:
            obj["points"] = [list(pt) for pt in b.points]
        if b.shape == "obb":
            obj["angle"] = b.angle
        if b.confidence is not None:
            obj["confidence"] = b.confidence
        if is_pair:
            out[b.side + "_objects"].append(obj)
        else:
            out["objects"].append(obj)
    return out
