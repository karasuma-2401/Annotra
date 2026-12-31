"""Standard Computer Vision dataset exporters (YOLO, COCO, Pascal VOC, CSV) and AI prediction importer."""

from __future__ import annotations

import csv
import io
import json
import math
import zipfile
from typing import Any
from xml.etree import ElementTree as ET


def obb_corners(xy: list[float], angle_deg: float) -> list[tuple[float, float]]:
    """Compute the 4 rotated corner points (x, y) of an OBB given unrotated xyxy and degrees."""
    x1, y1, x2, y2 = xy
    cx, cy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
    hw, hh = (x2 - x1) / 2.0, (y2 - y1) / 2.0
    rad = math.radians(angle_deg)
    cos_a, sin_a = math.cos(rad), math.sin(rad)
    corners = []
    for dx, dy in ((-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)):
        corners.append((cx + dx * cos_a - dy * sin_a, cy + dx * sin_a + dy * cos_a))
    return corners


def polygon_area(points: list[tuple[float, float]]) -> float:
    if len(points) < 3:
        return 0.0
    area = 0.0
    n = len(points)
    for i in range(n):
        x1, y1 = points[i]
        x2, y2 = points[(i + 1) % n]
        area += x1 * y2 - x2 * y1
    return abs(area) / 2.0


def _collect_entries(
    items: dict[str, dict[str, Any]],
    drafts_by_key: dict[str, dict[str, Any]],
    class_names: list[str],
    schema: dict[str, Any],
) -> list[dict[str, Any]]:
    """Normalize completed samples into per-image export entries."""
    entries: list[dict[str, Any]] = []
    is_pair = schema.get("image_layout") == "pair"
    for key, it in items.items():
        draft = drafts_by_key.get(key)
        if not draft:
            continue
        sides = ["before", "after"] if is_pair and "after" in it["images"] else list(it["images"])
        for side in sides:
            img_info = it["images"].get(side)
            if not img_info:
                continue
            w, h = img_info["size"]
            file_name = (
                f"{key}_{side}.png" if is_pair else img_info.get("filename") or f"{key}.png"
            )
            boxes = [
                b
                for b in draft.get("boxes", [])
                if b.get("side") == side
                and b.get("decision") != "rejected"
                and b.get("valid") != "false"
            ]
            entries.append(
                {
                    "sample_id": key,
                    "side": side,
                    "file_name": file_name,
                    "width": w,
                    "height": h,
                    "boxes": boxes,
                    "labels": draft.get("labels", []),
                    "attrs": draft.get("attrs", {}),
                    "notes": draft.get("notes", ""),
                }
            )
    return entries


def export_coco(
    project_name: str,
    items: dict[str, dict[str, Any]],
    drafts_by_key: dict[str, dict[str, Any]],
    class_names: list[str],
    schema: dict[str, Any],
) -> bytes:
    entries = _collect_entries(items, drafts_by_key, class_names, schema)
    cat_id_map = {name: idx + 1 for idx, name in enumerate(class_names)}
    categories = [
        {"id": cid, "name": name, "supercategory": "object"}
        for name, cid in cat_id_map.items()
    ]
    images = []
    annotations = []
    ann_id = 1
    for img_idx, entry in enumerate(entries, start=1):
        images.append(
            {
                "id": img_idx,
                "file_name": entry["file_name"],
                "width": entry["width"],
                "height": entry["height"],
                "sample_id": entry["sample_id"],
                "side": entry["side"],
                "labels": entry["labels"],
            }
        )
        for b in entry["boxes"]:
            cid = cat_id_map.get(b["cls"])
            if cid is None:
                continue
            shape = b.get("shape", "bbox")
            x1, y1, x2, y2 = b["xy"]
            bw, bh = max(0.0, x2 - x1), max(0.0, y2 - y1)
            ann: dict[str, Any] = {
                "id": ann_id,
                "image_id": img_idx,
                "category_id": cid,
                "bbox": [round(x1, 2), round(y1, 2), round(bw, 2), round(bh, 2)],
                "area": round(bw * bh, 2),
                "iscrowd": 0,
            }
            if shape == "polygon" and b.get("points"):
                pts = [(float(px), float(py)) for px, py in b["points"]]
                ann["segmentation"] = [[round(v, 2) for pt in pts for v in pt]]
                ann["area"] = round(polygon_area(pts), 2)
            elif shape == "obb":
                corners = obb_corners(b["xy"], float(b.get("angle", 0.0)))
                ann["segmentation"] = [[round(v, 2) for pt in corners for v in pt]]
                ann["rotation_deg"] = float(b.get("angle", 0.0))
            elif shape == "keypoint":
                pts = b.get("points") or [[(x1 + x2) / 2, (y1 + y2) / 2]]
                kps = []
                for px, py in pts:
                    kps.extend([round(float(px), 2), round(float(py), 2), 2])
                ann["keypoints"] = kps
                ann["num_keypoints"] = len(pts)
            annotations.append(ann)
            ann_id += 1

    payload = {
        "info": {"description": f"Annotra Export — {project_name}", "version": "2.0"},
        "images": images,
        "categories": categories,
        "annotations": annotations,
    }
    return json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")


def export_yolo_zip(
    project_name: str,
    items: dict[str, dict[str, Any]],
    drafts_by_key: dict[str, dict[str, Any]],
    class_names: list[str],
    schema: dict[str, Any],
) -> bytes:
    entries = _collect_entries(items, drafts_by_key, class_names, schema)
    class_idx = {name: i for i, name in enumerate(class_names)}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("classes.txt", "\n".join(class_names) + "\n")
        names_yaml = "\n".join(f"  {i}: {name}" for i, name in enumerate(class_names))
        zf.writestr(
            "data.yaml",
            f"# Exported from Annotra ({project_name})\npath: .\ntrain: images\nval: images\nnames:\n{names_yaml}\n",
        )
        for entry in entries:
            w = max(1, entry["width"])
            h = max(1, entry["height"])
            stem = entry["file_name"].rsplit(".", 1)[0]
            lines = []
            for b in entry["boxes"]:
                cid = class_idx.get(b["cls"])
                if cid is None:
                    continue
                shape = b.get("shape", "bbox")
                if shape == "polygon" and b.get("points"):
                    coords = " ".join(
                        f"{px / w:.6f} {py / h:.6f}" for px, py in b["points"]
                    )
                    lines.append(f"{cid} {coords}")
                elif shape == "obb":
                    corners = obb_corners(b["xy"], float(b.get("angle", 0.0)))
                    coords = " ".join(
                        f"{max(0.0, min(1.0, px / w)):.6f} {max(0.0, min(1.0, py / h)):.6f}"
                        for px, py in corners
                    )
                    lines.append(f"{cid} {coords}")
                else:
                    x1, y1, x2, y2 = b["xy"]
                    cx = ((x1 + x2) / 2.0) / w
                    cy = ((y1 + y2) / 2.0) / h
                    bw = (x2 - x1) / w
                    bh = (y2 - y1) / h
                    lines.append(f"{cid} {cx:.6f} {cy:.6f} {bw:.6f} {bh:.6f}")
            zf.writestr(f"labels/{stem}.txt", "\n".join(lines) + ("\n" if lines else ""))
    return buf.getvalue()


def export_voc_zip(
    project_name: str,
    items: dict[str, dict[str, Any]],
    drafts_by_key: dict[str, dict[str, Any]],
    class_names: list[str],
    schema: dict[str, Any],
) -> bytes:
    entries = _collect_entries(items, drafts_by_key, class_names, schema)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for entry in entries:
            root = ET.Element("annotation")
            ET.SubElement(root, "folder").text = project_name
            ET.SubElement(root, "filename").text = entry["file_name"]
            size_el = ET.SubElement(root, "size")
            ET.SubElement(size_el, "width").text = str(entry["width"])
            ET.SubElement(size_el, "height").text = str(entry["height"])
            ET.SubElement(size_el, "depth").text = "3"
            for b in entry["boxes"]:
                obj = ET.SubElement(root, "object")
                ET.SubElement(obj, "name").text = b["cls"]
                ET.SubElement(obj, "difficult").text = "0"
                bb = ET.SubElement(obj, "bndbox")
                x1, y1, x2, y2 = b["xy"]
                ET.SubElement(bb, "xmin").text = str(round(x1))
                ET.SubElement(bb, "ymin").text = str(round(y1))
                ET.SubElement(bb, "xmax").text = str(round(x2))
                ET.SubElement(bb, "ymax").text = str(round(y2))
            stem = entry["file_name"].rsplit(".", 1)[0]
            xml_bytes = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zf.writestr(f"annotations/{stem}.xml", xml_bytes)
    return buf.getvalue()


def export_csv(
    items: dict[str, dict[str, Any]],
    drafts_by_key: dict[str, dict[str, Any]],
    class_names: list[str],
    schema: dict[str, Any],
) -> bytes:
    entries = _collect_entries(items, drafts_by_key, class_names, schema)
    out = io.StringIO()
    writer = csv.writer(out)
    if schema.get("task_type") == "classification":
        writer.writerow(["sample_id", "file_name", "labels", "notes"])
        for entry in entries:
            writer.writerow(
                [
                    entry["sample_id"],
                    entry["file_name"],
                    ";".join(entry["labels"]),
                    entry["notes"],
                ]
            )
    else:
        writer.writerow(
            [
                "sample_id",
                "side",
                "file_name",
                "width",
                "height",
                "class",
                "shape",
                "xmin",
                "ymin",
                "xmax",
                "ymax",
                "angle",
                "points",
            ]
        )
        for entry in entries:
            for b in entry["boxes"]:
                x1, y1, x2, y2 = b["xy"]
                writer.writerow(
                    [
                        entry["sample_id"],
                        entry["side"],
                        entry["file_name"],
                        entry["width"],
                        entry["height"],
                        b["cls"],
                        b.get("shape", "bbox"),
                        round(x1, 2),
                        round(y1, 2),
                        round(x2, 2),
                        round(y2, 2),
                        b.get("angle", 0.0),
                        json.dumps(b.get("points", [])),
                    ]
                )
    return out.getvalue().encode("utf-8")


def parse_predictions_payload(
    payload: Any,
    items: dict[str, dict[str, Any]],
    valid_classes: set[str],
) -> dict[str, list[dict[str, Any]]]:
    """Parse standard prediction JSON list into per-sample proposal lists."""
    records = payload if isinstance(payload, list) else payload.get("predictions", [])
    if not isinstance(records, list):
        raise ValueError("Dự đoán cần ở dạng danh sách JSON hoặc {predictions: [...]}.")
    grouped: dict[str, list[dict[str, Any]]] = {}
    for rec in records:
        if not isinstance(rec, dict):
            continue
        key = str(rec.get("sample_id") or rec.get("id") or "").strip()
        if key not in items:
            continue
        it = items[key]
        default_side = "after" if "after" in it["images"] else next(iter(it["images"]))
        side = str(rec.get("side") or default_side)
        if side not in it["images"]:
            continue
        cls_name = str(rec.get("cls") or rec.get("class") or rec.get("label") or "").strip()
        if cls_name not in valid_classes:
            continue
        w, h = it["images"][side]["size"]
        shape = str(rec.get("shape") or "bbox")
        if shape not in ("bbox", "polygon", "obb", "keypoint"):
            shape = "bbox"
        points = rec.get("points") or []
        xy = rec.get("xy") or rec.get("bbox")
        if shape == "polygon" and isinstance(points, list) and len(points) >= 3:
            pts = [[max(0.0, min(float(w), float(p[0]))), max(0.0, min(float(h), float(p[1])))] for p in points]
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            xy = [min(xs), min(ys), max(xs), max(ys)]
            points = pts
        elif shape == "keypoint" and isinstance(points, list) and len(points) >= 1:
            px = max(0.0, min(float(w), float(points[0][0])))
            py = max(0.0, min(float(h), float(points[0][1])))
            points = [[px, py]]
            xy = [max(0.0, px - 6), max(0.0, py - 6), min(float(w), px + 6), min(float(h), py + 6)]
        else:
            if not isinstance(xy, list) or len(xy) != 4:
                continue
            x1, y1, x2, y2 = [float(v) for v in xy]
            x1, x2 = max(0.0, min(float(w), min(x1, x2))), max(0.0, min(float(w), max(x1, x2)))
            y1, y2 = max(0.0, min(float(h), min(y1, y2))), max(0.0, min(float(h), max(y1, y2)))
            if x2 <= x1 or y2 <= y1:
                continue
            xy = [round(x1, 2), round(y1, 2), round(x2, 2), round(y2, 2)]
        prop: dict[str, Any] = {
            "side": side,
            "cls": cls_name,
            "xy": xy,
            "shape": shape,
        }
        if points:
            prop["points"] = points
        if shape == "obb":
            prop["angle"] = float(rec.get("angle", 0.0))
        if rec.get("confidence") is not None:
            conf = float(rec["confidence"])
            if 0.0 <= conf <= 1.0:
                prop["confidence"] = round(conf, 4)
        grouped.setdefault(key, []).append(prop)
    return grouped
