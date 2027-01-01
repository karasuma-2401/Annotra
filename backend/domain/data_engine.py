"""Pure-domain Data Engine: image quality (dHash/blur/exposure), capability-aware Dataset Health,
group-aware Train/Val/Test split exporter, YOLO/COCO annotation importers,
FiftyOne-style prediction error analysis (TP/FP/FN), and local interactive contour segmentation."""

from __future__ import annotations

import io
import json
import math
import random
import re
import zipfile
from collections import Counter, deque
from pathlib import Path
from typing import Any

from PIL import Image

from backend.domain.capabilities import capabilities_for
from backend.domain.formats import export_coco, export_yolo_zip, obb_corners
from backend.domain.iaa import box_iou
from backend.domain.schema import schema_class_names


# ---------------------------------------------------------------------------
# 1. Image Quality (dHash, Laplacian Blur Variance, Exposure)
# ---------------------------------------------------------------------------


def compute_image_quality(raw_bytes: bytes) -> dict[str, Any]:
    """Compute perceptual 64-bit dHash, Laplacian blur score, and exposure flags using Pillow."""
    with Image.open(io.BytesIO(raw_bytes)) as im:
        gray = im.convert("L")
        # 64-bit dHash (9x8 horizontal gradient)
        small = gray.resize((9, 8), Image.Resampling.BILINEAR)
        px = list(small.tobytes())
        bits = 0
        for row in range(8):
            base = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
        dhash = f"{bits:016x}"

        # Downsample to <= 160px on long side for fast Laplacian blur + brightness stats
        w, h = gray.size
        scale = min(1.0, 160.0 / max(1, w, h))
        sw, sh = max(8, int(w * scale)), max(8, int(h * scale))
        sample_im = gray.resize((sw, sh), Image.Resampling.BILINEAR)
        data = list(sample_im.tobytes())
        n = max(1, len(data))
        mean_lum = sum(data) / n

        # Discrete 4-neighbor Laplacian variance
        lap_vals: list[float] = []
        for y in range(1, sh - 1):
            row_off = y * sw
            up_off = (y - 1) * sw
            dn_off = (y + 1) * sw
            for x in range(1, sw - 1):
                c = data[row_off + x]
                lap = (
                    data[up_off + x]
                    + data[dn_off + x]
                    + data[row_off + x - 1]
                    + data[row_off + x + 1]
                    - 4 * c
                )
                lap_vals.append(float(lap))
        if lap_vals:
            lap_mean = sum(lap_vals) / len(lap_vals)
            blur_var = sum((v - lap_mean) ** 2 for v in lap_vals) / len(lap_vals)
        else:
            blur_var = 0.0

        flags: list[str] = []
        if blur_var < 65.0:
            flags.append("blurry")
        if mean_lum < 35.0:
            flags.append("too_dark")
        elif mean_lum > 225.0:
            flags.append("overexposed")

        return {
            "dhash": dhash,
            "blur_score": round(blur_var, 1),
            "brightness": round(mean_lum, 1),
            "flags": flags,
        }


def hamming_distance(hex_a: str, hex_b: str) -> int:
    try:
        return (int(hex_a, 16) ^ int(hex_b, 16)).bit_count()
    except ValueError:
        return 64


def find_near_duplicates(
    quality_by_key: dict[str, dict[str, Any]], max_dist: int = 6
) -> list[dict[str, Any]]:
    """Cluster visually identical or near-duplicate images by 64-bit dHash Hamming distance."""
    keys = [k for k, q in quality_by_key.items() if q and q.get("dhash")]
    visited: set[str] = set()
    clusters: list[dict[str, Any]] = []
    for i, k1 in enumerate(keys):
        if k1 in visited:
            continue
        h1 = quality_by_key[k1]["dhash"]
        group = [k1]
        max_seen_dist = 0
        for k2 in keys[i + 1 :]:
            if k2 in visited:
                continue
            d = hamming_distance(h1, quality_by_key[k2]["dhash"])
            if d <= max_dist:
                group.append(k2)
                max_seen_dist = max(max_seen_dist, d)
        if len(group) > 1:
            for g in group:
                visited.add(g)
            clusters.append(
                {
                    "keys": group,
                    "size": len(group),
                    "exact": max_seen_dist == 0,
                    "max_hamming": max_seen_dist,
                }
            )
    clusters.sort(key=lambda c: (-c["size"], c["max_hamming"]))
    return clusters


# ---------------------------------------------------------------------------
# 2. Capability-Aware Dataset Health
# ---------------------------------------------------------------------------


def compute_dataset_health(
    pmeta: dict[str, Any],
    pitems: dict[str, dict[str, Any]],
    drafts_by_key: dict[str, dict[str, Any]],
    quality_by_key: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    schema = pmeta.get("schema") or {}
    task_type = schema.get("task_type", "detection")
    caps = capabilities_for(schema)
    class_names = schema_class_names(schema)

    class_counts: Counter[str] = Counter({c: 0 for c in class_names})
    total_samples = len(pitems)
    labeled_samples = 0
    empty_samples: list[str] = []
    total_annotations = 0

    # COCO size buckets (pixel area) & 8x8 spatial center heatmap
    size_buckets = {"small": 0, "medium": 0, "large": 0}
    heatmap = [[0] * 8 for _ in range(8)]

    # Pair-specific stats
    pair_changed = 0
    pair_unchanged = 0
    # Keypoint stats
    keypoint_total = 0
    # Classification stats
    multi_label_samples = 0

    for key, it in pitems.items():
        draft = drafts_by_key.get(key) or {}
        if task_type == "classification":
            labels = draft.get("labels") or []
            if labels:
                labeled_samples += 1
                if len(labels) > 1:
                    multi_label_samples += 1
                for lb in labels:
                    class_counts[lb] += 1
                    total_annotations += 1
            else:
                empty_samples.append(key)
            continue

        boxes = [
            b
            for b in draft.get("boxes", [])
            if b.get("decision") != "rejected" and b.get("valid") != "false"
        ]
        if boxes:
            labeled_samples += 1
        else:
            empty_samples.append(key)

        if task_type == "pair_detection":
            if any(b.get("side") == "after" for b in boxes):
                pair_changed += 1
            elif draft:
                pair_unchanged += 1

        for b in boxes:
            total_annotations += 1
            cls_name = b.get("cls", "")
            if cls_name:
                class_counts[cls_name] += 1
            side = b.get("side", "real")
            w, h = (it.get("images", {}).get(side) or {}).get("size", [1, 1])
            w, h = max(1, w), max(1, h)
            x1, y1, x2, y2 = b.get("xy", [0, 0, 0, 0])
            area = max(0.0, x2 - x1) * max(0.0, y2 - y1)
            if area < 32 * 32:
                size_buckets["small"] += 1
            elif area < 96 * 96:
                size_buckets["medium"] += 1
            else:
                size_buckets["large"] += 1

            cx = max(0.0, min(0.9999, ((x1 + x2) / 2.0) / w))
            cy = max(0.0, min(0.9999, ((y1 + y2) / 2.0) / h))
            heatmap[int(cy * 8)][int(cx * 8)] += 1
            if b.get("shape") == "keypoint":
                keypoint_total += len(b.get("points") or [1])

    # Quality flags & near-duplicate clusters
    blurry_keys: list[str] = []
    dark_keys: list[str] = []
    bright_keys: list[str] = []
    for key, q in quality_by_key.items():
        flags = (q or {}).get("flags") or []
        if "blurry" in flags:
            blurry_keys.append(key)
        if "too_dark" in flags:
            dark_keys.append(key)
        if "overexposed" in flags:
            bright_keys.append(key)
    dup_clusters = find_near_duplicates(quality_by_key, max_dist=6)

    # Class balance imbalance ratio
    non_zero = [c for c in class_counts.values() if c > 0]
    imbalance_ratio = (
        round(max(non_zero) / min(non_zero), 2) if len(non_zero) >= 2 else 1.0
    )

    modality_metrics: dict[str, Any] = {}
    health_metrics = set(caps.get("health_metrics") or [])
    if "coco_box_size" in health_metrics:
        modality_metrics["size_buckets"] = size_buckets
        modality_metrics["spatial_heatmap"] = heatmap
    if task_type == "pair_detection":
        modality_metrics["pair_changed"] = pair_changed
        modality_metrics["pair_unchanged"] = pair_unchanged
    if task_type == "keypoint":
        modality_metrics["keypoint_total"] = keypoint_total
    if task_type == "classification":
        modality_metrics["multi_label_samples"] = multi_label_samples

    return {
        "task_type": task_type,
        "capabilities": caps,
        "summary": {
            "total_samples": total_samples,
            "labeled_samples": labeled_samples,
            "empty_samples_count": len(empty_samples),
            "total_annotations": total_annotations,
            "avg_annotations_per_sample": round(
                total_annotations / max(1, total_samples), 2
            ),
            "imbalance_ratio": imbalance_ratio,
        },
        "class_distribution": [
            {"cls": k, "count": int(v)} for k, v in class_counts.most_common()
        ],
        "empty_samples": empty_samples[:50],
        "quality": {
            "blurry": blurry_keys[:50],
            "too_dark": dark_keys[:50],
            "overexposed": bright_keys[:50],
            "near_duplicates": dup_clusters[:30],
        },
        "modality_metrics": modality_metrics,
    }


# ---------------------------------------------------------------------------
# 3. Group-Aware Train / Val / Test Split & Export
# ---------------------------------------------------------------------------


def extract_group_key(sample_id: str, group_by: str) -> str:
    """Derive a leakage-safe group ID from sample_id (e.g., video/scene prefix)."""
    if group_by == "prefix":
        # Strip trailing frame/index numbers like _001, -frame12, _f03
        m = re.match(r"^([a-zA-Z0-9]+?)(?:[_-](?:frame|f|img)?\d+)+$", sample_id, re.I)
        if m:
            return m.group(1).lower()
        parts = re.split(r"[_-]", sample_id)
        return parts[0].lower() if len(parts) > 1 and parts[0] else sample_id.lower()
    if group_by == "folder":
        return sample_id.split("/")[0].lower() if "/" in sample_id else sample_id.lower()
    return sample_id


def compute_group_split(
    sample_keys: list[str],
    *,
    train_ratio: float = 0.7,
    val_ratio: float = 0.2,
    test_ratio: float = 0.1,
    group_by: str = "none",
    seed: int = 42,
) -> dict[str, list[str]]:
    """Split sample keys into train/val/test without breaking groups across splits."""
    total_r = max(1e-6, train_ratio + val_ratio + test_ratio)
    tr_r = train_ratio / total_r
    va_r = val_ratio / total_r

    groups: dict[str, list[str]] = {}
    for k in sorted(sample_keys):
        gk = extract_group_key(k, group_by)
        groups.setdefault(gk, []).append(k)

    group_list = list(groups.items())
    rng = random.Random(seed)
    rng.shuffle(group_list)

    n_total = len(sample_keys)
    target_train = round(n_total * tr_r)
    target_val = round(n_total * va_r)

    splits: dict[str, list[str]] = {"train": [], "val": [], "test": []}
    for _, members in group_list:
        if len(splits["train"]) < target_train or (
            len(splits["train"]) == 0 and tr_r > 0
        ):
            splits["train"].extend(members)
        elif len(splits["val"]) < target_val or (
            len(splits["val"]) == 0 and va_r > 0 and test_ratio < val_ratio
        ):
            splits["val"].extend(members)
        else:
            splits["test"].extend(members)

    for s in splits:
        splits[s].sort()
    return splits


def export_split_zip(
    project_name: str,
    schema: dict[str, Any],
    pitems: dict[str, dict[str, Any]],
    drafts_by_key: dict[str, dict[str, Any]],
    *,
    fmt: str = "yolo",
    train_ratio: float = 0.7,
    val_ratio: float = 0.2,
    test_ratio: float = 0.1,
    group_by: str = "none",
    seed: int = 42,
) -> bytes:
    """Export group-aware train/val/test split ZIP in YOLO or COCO format."""
    class_names = schema_class_names(schema)
    splits = compute_group_split(
        list(pitems.keys()),
        train_ratio=train_ratio,
        val_ratio=val_ratio,
        test_ratio=test_ratio,
        group_by=group_by,
        seed=seed,
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        manifest = {
            "project": project_name,
            "format": fmt,
            "group_by": group_by,
            "seed": seed,
            "counts": {k: len(v) for k, v in splits.items()},
            "splits": splits,
        }
        zf.writestr("split_manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False))

        if fmt == "coco":
            for split_name, keys in splits.items():
                sub_items = {k: pitems[k] for k in keys if k in pitems}
                sub_drafts = {k: drafts_by_key[k] for k in keys if k in drafts_by_key}
                raw = export_coco(
                    f"{project_name}-{split_name}",
                    sub_items,
                    sub_drafts,
                    class_names,
                    schema,
                )
                zf.writestr(f"annotations/{split_name}.json", raw)
        else:
            # YOLO train/val/test structure + data.yaml
            zf.writestr("classes.txt", "\n".join(class_names) + "\n")
            names_yaml = "\n".join(
                f"  {i}: {name}" for i, name in enumerate(class_names)
            )
            zf.writestr(
                "data.yaml",
                f"# Annotra Split Export ({project_name})\n"
                f"path: .\n"
                f"train: train/images\n"
                f"val: val/images\n"
                f"test: test/images\n"
                f"names:\n{names_yaml}\n",
            )
            for split_name, keys in splits.items():
                sub_items = {k: pitems[k] for k in keys if k in pitems}
                sub_drafts = {k: drafts_by_key[k] for k in keys if k in drafts_by_key}
                sub_zip = export_yolo_zip(
                    f"{project_name}-{split_name}",
                    sub_items,
                    sub_drafts,
                    class_names,
                    schema,
                )
                with zipfile.ZipFile(io.BytesIO(sub_zip), "r") as szf:
                    for info in szf.infolist():
                        if info.filename.startswith("labels/"):
                            rel = info.filename[len("labels/") :]
                            zf.writestr(f"{split_name}/labels/{rel}", szf.read(info))
    return buf.getvalue()


# ---------------------------------------------------------------------------
# 4. Import Existing Annotations (COCO .json & YOLO .zip)
# ---------------------------------------------------------------------------


def _match_sample_lookup(pitems: dict[str, dict[str, Any]]) -> dict[str, tuple[str, str]]:
    """Build filename/stem -> (sample_id, side) lookup map."""
    lookup: dict[str, tuple[str, str]] = {}
    for key, it in pitems.items():
        imgs = it.get("images") or {}
        default_side = "after" if "after" in imgs else next(iter(imgs), "real")
        lookup[key.lower()] = (key, default_side)
        for side, info in imgs.items():
            fname = (info.get("filename") or "").lower()
            if fname:
                lookup[fname] = (key, side)
                lookup[Path(fname).stem.lower()] = (key, side)
            lookup[f"{key}_{side}".lower()] = (key, side)
    return lookup


def parse_coco_annotations(
    payload: dict[str, Any],
    pitems: dict[str, dict[str, Any]],
    schema: dict[str, Any],
) -> dict[str, list[dict[str, Any]]]:
    """Parse COCO JSON annotations into per-sample Annotra box dicts."""
    if not isinstance(payload, dict) or "images" not in payload or "annotations" not in payload:
        raise ValueError("Tệp COCO JSON cần chứa các trường 'images' và 'annotations'.")
    valid_classes = set(schema_class_names(schema))
    cat_map = {
        int(c["id"]): str(c["name"])
        for c in payload.get("categories", [])
        if "id" in c and "name" in c
    }
    lookup = _match_sample_lookup(pitems)
    img_to_target: dict[int, tuple[str, str]] = {}
    for img in payload.get("images", []):
        img_id = img.get("id")
        if img_id is None:
            continue
        candidates = [
            str(img.get("sample_id") or "").lower(),
            str(img.get("file_name") or "").lower(),
            Path(str(img.get("file_name") or "")).name.lower(),
            Path(str(img.get("file_name") or "")).stem.lower(),
        ]
        for cand in candidates:
            if cand and cand in lookup:
                key, side = lookup[cand]
                if img.get("side") and img["side"] in pitems[key]["images"]:
                    side = img["side"]
                img_to_target[int(img_id)] = (key, side)
                break

    grouped: dict[str, list[dict[str, Any]]] = {}
    for idx, ann in enumerate(payload.get("annotations", [])):
        img_id = ann.get("image_id")
        if img_id is None or int(img_id) not in img_to_target:
            continue
        cls_name = cat_map.get(int(ann.get("category_id", -1)), "")
        if cls_name not in valid_classes:
            continue
        key, side = img_to_target[int(img_id)]
        w, h = pitems[key]["images"][side]["size"]
        shape = "bbox"
        points: list[list[float]] = []
        angle = float(ann.get("rotation_deg", 0.0) or 0.0)

        seg = ann.get("segmentation")
        if isinstance(seg, list) and seg and isinstance(seg[0], list) and len(seg[0]) >= 6:
            flat = seg[0]
            pts = [
                [max(0.0, min(float(w), float(flat[i]))), max(0.0, min(float(h), float(flat[i + 1])))]
                for i in range(0, len(flat) - 1, 2)
            ]
            if len(pts) >= 3:
                shape = "obb" if "rotation_deg" in ann else "polygon"
                if shape == "polygon":
                    points = pts

        kps = ann.get("keypoints")
        if isinstance(kps, list) and len(kps) >= 3:
            shape = "keypoint"
            points = [[max(0.0, min(float(w), float(kps[0]))), max(0.0, min(float(h), float(kps[1])))]]

        bbox = ann.get("bbox")
        if isinstance(bbox, list) and len(bbox) == 4:
            x, y, bw, bh = [float(v) for v in bbox]
            x1 = max(0.0, min(float(w), x))
            y1 = max(0.0, min(float(h), y))
            x2 = max(x1 + 1.0, min(float(w), x + bw))
            y2 = max(y1 + 1.0, min(float(h), y + bh))
        elif points:
            xs = [p[0] for p in points]
            ys = [p[1] for p in points]
            x1, y1 = min(xs), min(ys)
            x2, y2 = max(x1 + 1.0, max(xs)), max(y1 + 1.0, max(ys))
        else:
            continue

        grouped.setdefault(key, []).append(
            {
                "id": f"{side}-imp{idx}",
                "cls": cls_name,
                "side": side,
                "xy": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                "shape": shape,
                "points": points,
                "angle": angle,
                "source": None,
                "decision": "manual",
                "new": "",
                "valid": "",
                "occ": "",
                "match": "",
                "notes": "",
            }
        )
    return grouped


def parse_yolo_zip_annotations(
    zip_bytes: bytes,
    pitems: dict[str, dict[str, Any]],
    schema: dict[str, Any],
) -> dict[str, list[dict[str, Any]]]:
    """Parse YOLO .zip (labels/*.txt + optional classes.txt) into per-sample Annotra boxes."""
    schema_classes = schema_class_names(schema)
    valid_classes = set(schema_classes)
    lookup = _match_sample_lookup(pitems)

    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes), "r")
    except zipfile.BadZipFile:
        raise ValueError("Tệp ZIP nhãn YOLO không hợp lệ.") from None

    with zf:
        class_list = list(schema_classes)
        for info in zf.infolist():
            if Path(info.filename).name.lower() == "classes.txt":
                lines = [
                    ln.strip()
                    for ln in zf.read(info).decode("utf-8", errors="ignore").splitlines()
                    if ln.strip()
                ]
                if lines:
                    class_list = lines
                break

        grouped: dict[str, list[dict[str, Any]]] = {}
        idx_counter = 0
        for info in zf.infolist():
            if info.is_dir():
                continue
            p = Path(info.filename)
            if p.suffix.lower() != ".txt" or p.name.lower() == "classes.txt":
                continue
            stem = p.stem.lower()
            if stem not in lookup:
                continue
            key, side = lookup[stem]
            w, h = pitems[key]["images"][side]["size"]
            text = zf.read(info).decode("utf-8", errors="ignore")
            for ln in text.splitlines():
                parts = ln.strip().split()
                if len(parts) < 5:
                    continue
                try:
                    cid = int(parts[0])
                    vals = [float(v) for v in parts[1:]]
                except ValueError:
                    continue
                if cid < 0 or cid >= len(class_list):
                    continue
                cls_name = class_list[cid]
                if cls_name not in valid_classes:
                    continue
                if len(vals) == 4:
                    cx, cy, bw, bh = vals
                    x1 = max(0.0, min(float(w), (cx - bw / 2.0) * w))
                    y1 = max(0.0, min(float(h), (cy - bh / 2.0) * h))
                    x2 = max(x1 + 1.0, min(float(w), (cx + bw / 2.0) * w))
                    y2 = max(y1 + 1.0, min(float(h), (cy + bh / 2.0) * h))
                    shape = "bbox"
                    pts: list[list[float]] = []
                elif len(vals) >= 6 and len(vals) % 2 == 0:
                    pts = [
                        [max(0.0, min(float(w), vals[i] * w)), max(0.0, min(float(h), vals[i + 1] * h))]
                        for i in range(0, len(vals), 2)
                    ]
                    xs = [pt[0] for pt in pts]
                    ys = [pt[1] for pt in pts]
                    x1, y1 = min(xs), min(ys)
                    x2, y2 = max(x1 + 1.0, max(xs)), max(y1 + 1.0, max(ys))
                    shape = "polygon"
                else:
                    continue
                idx_counter += 1
                grouped.setdefault(key, []).append(
                    {
                        "id": f"{side}-yimp{idx_counter}",
                        "cls": cls_name,
                        "side": side,
                        "xy": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                        "shape": shape,
                        "points": pts,
                        "angle": 0.0,
                        "source": None,
                        "decision": "manual",
                        "new": "",
                        "valid": "",
                        "occ": "",
                        "match": "",
                        "notes": "",
                    }
                )
    return grouped


# ---------------------------------------------------------------------------
# 5. Model Prediction Error Analysis (FiftyOne-style TP / FP / FN)
# ---------------------------------------------------------------------------


def compute_error_analysis(
    pitems: dict[str, dict[str, Any]],
    gt_by_key: dict[str, dict[str, Any]],
    pred_by_key: dict[str, list[dict[str, Any]]],
    *,
    iou_thresh: float = 0.5,
    conf_thresh: float = 0.25,
) -> dict[str, Any]:
    """Compare predicted boxes vs Ground Truth boxes and rank highest-error samples."""
    total_tp = total_fp = total_fn = 0
    per_class: dict[str, dict[str, int]] = {}
    sample_reports: list[dict[str, Any]] = []

    def bump(cls_name: str, field: str):
        bucket = per_class.setdefault(cls_name, {"tp": 0, "fp": 0, "fn": 0})
        bucket[field] += 1

    for key in sorted(pitems):
        gt_draft = gt_by_key.get(key) or {}
        gt_boxes = [
            b
            for b in gt_draft.get("boxes", [])
            if b.get("decision") != "rejected" and b.get("valid") != "false"
        ]
        preds = [
            p
            for p in pred_by_key.get(key, [])
            if p.get("confidence") is None or float(p["confidence"]) >= conf_thresh
        ]
        if not gt_boxes and not preds:
            continue

        # Sort predictions by confidence descending for greedy IoU matching
        preds_sorted = sorted(
            preds,
            key=lambda p: float(p.get("confidence") if p.get("confidence") is not None else 1.0),
            reverse=True,
        )
        matched_gt: set[int] = set()
        s_tp = s_fp = 0
        for pr in preds_sorted:
            best_iou = 0.0
            best_idx = -1
            for gi, gt in enumerate(gt_boxes):
                if gi in matched_gt:
                    continue
                if gt.get("cls") != pr.get("cls") or gt.get("side") != pr.get("side"):
                    continue
                iou = box_iou(pr["xy"], gt["xy"])
                if iou >= iou_thresh and iou > best_iou:
                    best_iou = iou
                    best_idx = gi
            if best_idx >= 0:
                matched_gt.add(best_idx)
                s_tp += 1
                bump(pr["cls"], "tp")
            else:
                s_fp += 1
                bump(pr["cls"], "fp")

        s_fn = 0
        for gi, gt in enumerate(gt_boxes):
            if gi not in matched_gt:
                s_fn += 1
                bump(gt["cls"], "fn")

        total_tp += s_tp
        total_fp += s_fp
        total_fn += s_fn
        sample_reports.append(
            {
                "id": key,
                "gt_count": len(gt_boxes),
                "pred_count": len(preds_sorted),
                "tp": s_tp,
                "fp": s_fp,
                "fn": s_fn,
                "error_score": s_fp + s_fn,
            }
        )

    sample_reports.sort(key=lambda r: (-r["error_score"], r["id"]))
    prec = total_tp / (total_tp + total_fp) if (total_tp + total_fp) else 0.0
    rec = total_tp / (total_tp + total_fn) if (total_tp + total_fn) else 0.0
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0

    class_metrics = []
    for cls_name, counts in sorted(per_class.items()):
        cp = counts["tp"] / (counts["tp"] + counts["fp"]) if (counts["tp"] + counts["fp"]) else 0.0
        cr = counts["tp"] / (counts["tp"] + counts["fn"]) if (counts["tp"] + counts["fn"]) else 0.0
        cf1 = (2 * cp * cr / (cp + cr)) if (cp + cr) else 0.0
        class_metrics.append(
            {
                "cls": cls_name,
                **counts,
                "precision": round(cp, 4),
                "recall": round(cr, 4),
                "f1": round(cf1, 4),
            }
        )

    return {
        "iou_thresh": iou_thresh,
        "conf_thresh": conf_thresh,
        "summary": {
            "evaluated_samples": len(sample_reports),
            "tp": total_tp,
            "fp": total_fp,
            "fn": total_fn,
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1": round(f1, 4),
        },
        "per_class": class_metrics,
        "worst_samples": sample_reports[:50],
    }


# ---------------------------------------------------------------------------
# 6. Local Interactive Click-to-Polygon (SAM Fallback with Color Region Grow)
# ---------------------------------------------------------------------------


def local_sam_segment(
    raw_bytes: bytes,
    x_norm: float,
    y_norm: float,
    color_tol: int = 34,
) -> list[list[float]]:
    """Fast local click-to-polygon contour extractor (works without external GPU SAM server).
    Returns a dense outer-hull/boundary polygon in pixel coordinates suitable for client-side RDP simplification."""
    with Image.open(io.BytesIO(raw_bytes)) as im:
        rgb = im.convert("RGB")
        orig_w, orig_h = rgb.size
        grid_max = 96
        scale = min(1.0, grid_max / max(1, orig_w, orig_h))
        gw, gh = max(12, int(orig_w * scale)), max(12, int(orig_h * scale))
        small = rgb.resize((gw, gh), Image.Resampling.BILINEAR)
        px = small.load()

    sx = max(0, min(gw - 1, int(x_norm * gw)))
    sy = max(0, min(gh - 1, int(y_norm * gh)))
    sr, sg, sb = px[sx, sy]
    tol_sq = color_tol * color_tol * 3

    visited = [[False] * gw for _ in range(gh)]
    q: deque[tuple[int, int]] = deque([(sx, sy)])
    visited[sy][sx] = True
    region: list[tuple[int, int]] = []
    max_cells = int(gw * gh * 0.45)

    while q and len(region) < max_cells:
        cx, cy = q.popleft()
        region.append((cx, cy))
        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if 0 <= nx < gw and 0 <= ny < gh and not visited[ny][nx]:
                r, g, b = px[nx, ny]
                dist_sq = (r - sr) ** 2 + (g - sg) ** 2 + (b - sb) ** 2
                if dist_sq <= tol_sq:
                    visited[ny][nx] = True
                    q.append((nx, ny))

    # Extract boundary pixels & angularly sort around centroid to produce a clean dense contour
    region_set = set(region)
    if len(region_set) < 6:
        # Fallback: small circle around click point
        cx_px, cy_px = x_norm * orig_w, y_norm * orig_h
        rad = max(12.0, min(orig_w, orig_h) * 0.08)
        return [
            [
                round(max(0.0, min(orig_w, cx_px + rad * math.cos(2 * math.pi * i / 24))), 1),
                round(max(0.0, min(orig_h, cy_px + rad * math.sin(2 * math.pi * i / 24))), 1),
            ]
            for i in range(24)
        ]

    boundary = [
        (x, y)
        for (x, y) in region_set
        if any(
            (x + dx, y + dy) not in region_set
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
        )
    ]
    if len(boundary) < 4:
        boundary = list(region_set)

    # Angular ray-bucket outer contour (72 bins -> dense realistic polygon for RDP slider!)
    mean_x = sum(p[0] for p in region) / len(region)
    mean_y = sum(p[1] for p in region) / len(region)
    bins = 72
    farthest: list[tuple[float, tuple[int, int]] | None] = [None] * bins
    for bx, by in boundary:
        ang = math.atan2(by - mean_y, bx - mean_x)
        bidx = int(((ang + math.pi) / (2 * math.pi)) * bins) % bins
        d2 = (bx - mean_x) ** 2 + (by - mean_y) ** 2
        if farthest[bidx] is None or d2 > farthest[bidx][0]:
            farthest[bidx] = (d2, (bx, by))

    inv_x = orig_w / gw
    inv_y = orig_h / gh
    poly: list[list[float]] = []
    for entry in farthest:
        if entry is not None:
            bx, by = entry[1]
            poly.append(
                [
                    round(max(0.0, min(orig_w, (bx + 0.5) * inv_x)), 1),
                    round(max(0.0, min(orig_h, (by + 0.5) * inv_y)), 1),
                ]
            )
    return poly if len(poly) >= 3 else [[0.0, 0.0], [float(orig_w), 0.0], [float(orig_w), float(orig_h)]]
