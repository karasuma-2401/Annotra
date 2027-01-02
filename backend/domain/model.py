import hashlib
import json
from typing import Literal

from fastapi import HTTPException
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field


def digest(b):
    return hashlib.sha256(b).hexdigest()


def is_rescuepair_project(pmeta: dict | None) -> bool:
    if not pmeta:
        return True
    if pmeta.get("is_rescuepair") is not None:
        return bool(pmeta.get("is_rescuepair"))
    if pmeta.get("is_legacy", True):
        return True
    if pmeta.get("template") == "rescuepair_audit":
        return True
    schema = pmeta.get("schema")
    return isinstance(schema, dict) and schema.get("template") == "rescuepair_audit"


def classes(profile):
    if profile not in ("legacy-v1", "v2.1"):
        raise ValueError("Unknown ontology")
    return [
        "firefighter" if profile == "legacy-v1" else "rescue_personnel",
        "rescue_boat",
        "helicopter",
        "ambulance",
        "emergency_vehicle",
    ]


def load_project(path):
    raw = path.read_bytes()
    return parse_manifest(raw, path)


def parse_manifest(raw, path=None):
    import re

    items = {}
    for item in json.loads(raw):
        key = item["id"]
        if (
            not isinstance(key, str)
            or not re.fullmatch(r"[\w.-]{1,128}", key)
            or key in {".", ".."}
            or key in items
        ):
            raise ValueError("Invalid ID")
        names = classes(item["ontology"])
        if item["first"] not in ("A1", "A2") or item["mode"] not in (
            "blank",
            "assisted",
            "independent",
        ):
            raise ValueError(key)
        if set(item["images"]) not in ({"before", "after"}, {"real"}):
            raise ValueError(key)
        if item["mode"] != "assisted" and item.get("proposals"):
            raise ValueError("Unexpected proposals")
        if item["mode"] == "assisted" and (
            item["method"] not in ("pair", "after_only") or not item["run"]
        ):
            raise ValueError(key)
        for info in item["images"].values():
            if path is None:
                if (
                    not re.fullmatch("[a-f0-9]{64}", info["sha256"])
                    or len(info["size"]) != 2
                    or not all(type(n) is int and n > 0 for n in info["size"])
                ):
                    raise ValueError(key)
                continue
            f = (path.parent / info["file"]).resolve()
            if (
                not f.is_relative_to(path.parent.resolve())
                or digest(f.read_bytes()) != info["sha256"]
            ):
                raise ValueError(key)
            with Image.open(f) as im:
                if im.format not in ("JPEG", "PNG", "WEBP"):
                    raise ValueError(key)
                info["size"] = im.size
                im.verify()
        for p in item.get("proposals", []):
            if p["cls"] not in names or not geometry(p, item):
                raise ValueError(key)
        items[key] = item
    if not items:
        raise ValueError("Empty manifest")
    return digest(raw), items


def geometry(b, item):
    w, h = item["images"][b["side"]]["size"]
    x, y, r, t = b["xy"]
    return 0 <= x < r <= w and 0 <= y < t <= h


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Box(Strict):
    id: str = Field(max_length=180)
    side: Literal["before", "after", "real"]
    cls: str
    xy: tuple[float, float, float, float]
    shape: Literal["bbox", "polygon", "obb", "keypoint"] = "bbox"
    points: list[tuple[float, float]] = Field(default_factory=list, max_length=512)
    angle: float = Field(default=0.0, ge=-180.0, le=180.0)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    source: int | None = None
    decision: Literal["pending", "accepted", "modified", "rejected", "manual"]
    new: Literal["", "true", "false", "ambiguous"] = ""
    valid: Literal["", "true", "ambiguous", "false"] = ""
    match: str = ""
    occ: Literal["", "none", "partial", "heavy"] = ""
    notes: str = Field(default="", max_length=4000)
    attrs: dict[str, str | bool] = Field(default_factory=dict)


class Draft(Strict):
    boxes: list[Box] = Field(max_length=2000)
    labels: list[str] = Field(default_factory=list, max_length=64)
    attrs: dict[str, str | bool] = Field(default_factory=dict)
    scanned: bool = False
    status: Literal[
        "",
        "valid",
        "missing_requested_object",
        "invalid_object",
        "severe_scene_corruption",
        "ambiguous",
    ] = ""
    view: Literal["", "ground", "elevated", "aerial"] = ""
    notes: str = Field(default="", max_length=4000)
    reason: str = Field(default="", max_length=4000)
    seconds: float = Field(default=0, ge=0)
    pause: float = Field(default=0, ge=0)
    revealed: bool = False


def check(d, item, review, submit):
    def require(ok, msg):
        if not ok:
            raise HTTPException(422, msg)

    seen = set()
    sources = set()
    before = {
        b.id: b.cls
        for b in d.boxes
        if b.side == "before" and b.valid == "true" and b.decision != "rejected"
    }
    linked = set()
    props = item.get("proposals", [])
    ontology = item.get("ontology")
    valid_classes = classes(ontology) if ontology in ("legacy-v1", "v2.1") else classes("v2.1")
    for b in d.boxes:
        require(b.id.startswith(b.side + "-") and b.id not in seen, "ID không hợp lệ")
        seen.add(b.id)
        require(
            b.cls in valid_classes
            and b.side in item["images"]
            and geometry(b.model_dump(), item),
            "Lớp hoặc tọa độ không hợp lệ",
        )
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
                require(
                    b.cls == p["cls"]
                    and [float(v) for v in b.xy] == [float(v) for v in p["xy"]],
                    "Khung đã thay đổi",
                )
        if not submit or b.decision == "rejected":
            continue
        require(b.decision != "pending", "Còn gợi ý chưa duyệt")
        require(b.valid and b.occ, "Thiếu vai trò hoặc che khuất")
        if b.valid != "true":
            require(b.notes.strip(), "Cần ghi chú vùng khó hoặc đối tượng sai")
        if b.side == "after" and b.valid != "false":
            require(b.new, "Thiếu nguồn gốc")
            if b.new == "false":
                require(
                    before.get(b.match) == b.cls and b.match not in linked,
                    "Kiểm tra liên kết Before",
                )
                linked.add(b.match)
            else:
                require(not b.match, "Liên kết thừa")
    require(len(sources) == len(props), "Thiếu quyết định cho gợi ý")
    if submit:
        require(d.scanned, "Cần rà toàn ảnh")
        has_instruction = bool(str(item.get("instruction") or "").strip())
        require(
            d.view
            if "real" in item["images"]
            else d.status and (d.revealed or not has_instruction),
            "Thiếu góc nhìn hoặc trạng thái cặp",
        )
        if review:
            require(d.reason.strip(), "Ghi kết luận bước 2")


def render(item, d, step, users, minutes):
    real = "real" in item["images"]
    out = {
        "image_id" if real else "pair_id": item["id"],
        "annotation": {
            "step": step,
            "annotators": users,
            "minutes_spent": round(minutes, 3),
            "guideline_version": "2.1",
            "proposals_shown": item.get("method", "none")
            if item["mode"] == "assisted"
            else "none",
        },
        "ignore_regions": [],
    }
    if real:
        out.update(scene={"viewpoint": d.view}, objects=[])
    else:
        out.update(
            before_objects=[],
            after_objects=[],
            before_ignore_regions=[],
            generation_status=d.status,
            pair_notes=d.notes,
        )
    for b in d.boxes:
        if b.decision == "rejected" or b.valid == "false":
            continue
        obj = {
            "object_id": b.id,
            "class_name": b.cls,
            "bbox_xyxy": b.xy,
            "occlusion": b.occ,
            "annotation_notes": b.notes,
        }
        dest = "objects" if real else b.side + "_objects"
        if b.side == "after":
            obj.update(
                is_newly_added=b.new,
                is_valid_rescue=b.valid,
                match_before=b.match or None,
            )
        if b.valid == "ambiguous":
            dest = "before_ignore_regions" if b.side == "before" else "ignore_regions"
            obj["is_valid_rescue"] = "ambiguous"
        out[dest].append(obj)
    return out


def merged_record(item, records, decision):
    """Rebuild an adjudicated sandbox record exclusively from immutable submissions."""
    base = decision.get("base")
    picks = decision.get("picks")
    if (
        base not in ("left", "right")
        or not isinstance(picks, list)
        or len(picks) > 2000
    ):
        raise ValueError("Chọn bản nền và danh sách box hợp lệ.")
    sides = dict(zip(("left", "right"), records, strict=True))
    boxes = []
    for pick in picks:
        if (
            not isinstance(pick, list)
            or len(pick) != 2
            or pick[0] not in ("left", "right")
            or type(pick[1]) is not int
            or not 0 <= pick[1] < len(sides[pick[0]]["draft"]["boxes"])
        ):
            raise ValueError("Box được chọn không tồn tại.")
        boxes.append(sides[pick[0]]["draft"]["boxes"][pick[1]])
    draft = Draft.model_validate(dict(sides[base]["draft"], boxes=boxes))
    check(draft, item, False, True)
    authors = [r["label"]["annotation"]["annotators"][-1] for r in records]
    minutes = sum(r["draft"]["seconds"] for r in records) / 60
    label = render(item, draft, "adjudicated", authors, minutes)
    return {
        "label": json.loads(json.dumps(label)),
        "draft": draft.model_dump(mode="json"),
        "source_revisions": [r["revision"] for r in records],
        "ontology": item["ontology"],
        "images": {side: i["sha256"] for side, i in item["images"].items()},
        "run": item.get("run"),
        "report_sha256": item.get("report_sha256"),
    }
