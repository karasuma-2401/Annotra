"""Inter-Annotator Agreement (IAA) metrics: Box IoU, greedy Box F1, and Cohen's Kappa."""

from __future__ import annotations

from collections import Counter
from typing import Any


def box_iou(a: list[float], b: list[float]) -> float:
    """Compute intersection-over-union for two [x1, y1, x2, y2] bounding boxes."""
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0.0, ix2 - ix1)
    ih = max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0.0 else 0.0


def _active_boxes(draft: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        b
        for b in draft.get("boxes", [])
        if b.get("decision") != "rejected" and b.get("valid", "true") != "false"
    ]


def _sample_category(draft: dict[str, Any]) -> str:
    labels = draft.get("labels")
    if isinstance(labels, list) and labels:
        return "|".join(sorted(str(x) for x in labels))
    status = draft.get("status") or draft.get("view")
    if status:
        return str(status)
    return ""


def compute_pair_iaa(
    left_draft: dict[str, Any],
    right_draft: dict[str, Any],
    iou_thresh: float = 0.5,
) -> dict[str, Any]:
    """Compute greedy 1-to-1 box matching IAA between two independent drafts."""
    left_boxes = _active_boxes(left_draft)
    right_boxes = _active_boxes(right_draft)

    candidates: list[tuple[float, int, int]] = []
    for li, lb in enumerate(left_boxes):
        for ri, rb in enumerate(right_boxes):
            if lb.get("side") != rb.get("side") or lb.get("cls") != rb.get("cls"):
                continue
            iou = box_iou(lb["xy"], rb["xy"])
            if iou >= iou_thresh:
                candidates.append((iou, li, ri))
    candidates.sort(key=lambda t: t[0], reverse=True)

    used_left: set[int] = set()
    used_right: set[int] = set()
    matched_ious: list[float] = []
    matched_by_cls: Counter[str] = Counter()

    for iou, li, ri in candidates:
        if li in used_left or ri in used_right:
            continue
        used_left.add(li)
        used_right.add(ri)
        matched_ious.append(iou)
        matched_by_cls[left_boxes[li]["cls"]] += 1

    matched = len(matched_ious)
    n_left = len(left_boxes)
    n_right = len(right_boxes)
    if n_left == 0 and n_right == 0:
        f1 = 1.0
        mean_iou = 1.0
    else:
        denom = n_left + n_right
        f1 = (2.0 * matched / denom) if denom > 0 else 0.0
        mean_iou = (sum(matched_ious) / matched) if matched > 0 else 0.0

    left_cat = _sample_category(left_draft)
    right_cat = _sample_category(right_draft)
    status_agree = (left_cat == right_cat) if (left_cat or right_cat) else None

    return {
        "matched": matched,
        "left_count": n_left,
        "right_count": n_right,
        "mean_iou": round(mean_iou, 4),
        "f1": round(f1, 4),
        "status_agree": status_agree,
        "left_cat": left_cat,
        "right_cat": right_cat,
        "per_class": {
            "left": dict(Counter(b["cls"] for b in left_boxes)),
            "right": dict(Counter(b["cls"] for b in right_boxes)),
            "matched": dict(matched_by_cls),
        },
    }


def cohen_kappa(left_labels: list[str], right_labels: list[str]) -> float | None:
    """Compute Cohen's Kappa across paired categorical labels."""
    pairs = [(a, b) for a, b in zip(left_labels, right_labels) if a or b]
    n = len(pairs)
    if n == 0:
        return None
    agree = sum(1 for a, b in pairs if a == b)
    po = agree / n
    left_counts = Counter(a for a, _ in pairs)
    right_counts = Counter(b for _, b in pairs)
    categories = set(left_counts) | set(right_counts)
    pe = sum((left_counts[c] / n) * (right_counts[c] / n) for c in categories)
    if pe >= 1.0:
        return 1.0 if po >= 1.0 else 0.0
    return round((po - pe) / (1.0 - pe), 4)


def aggregate_iaa(
    draft_pairs: list[tuple[str, dict[str, Any], dict[str, Any]]],
    iou_thresh: float = 0.5,
) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """Compute per-sample IAA map and project-wide aggregate consensus statistics."""
    per_sample: dict[str, dict[str, Any]] = {}
    total_matched = 0
    total_left = 0
    total_right = 0
    iou_values: list[float] = []
    f1_values: list[float] = []
    left_cats: list[str] = []
    right_cats: list[str] = []
    cls_left: Counter[str] = Counter()
    cls_right: Counter[str] = Counter()
    cls_matched: Counter[str] = Counter()

    for key, left_draft, right_draft in draft_pairs:
        res = compute_pair_iaa(left_draft, right_draft, iou_thresh=iou_thresh)
        per_sample[key] = {
            "matched": res["matched"],
            "left_count": res["left_count"],
            "right_count": res["right_count"],
            "mean_iou": res["mean_iou"],
            "f1": res["f1"],
            "status_agree": res["status_agree"],
        }
        total_matched += res["matched"]
        total_left += res["left_count"]
        total_right += res["right_count"]
        if res["matched"] > 0 or (res["left_count"] == 0 and res["right_count"] == 0):
            iou_values.append(res["mean_iou"])
        f1_values.append(res["f1"])
        if res["left_cat"] or res["right_cat"]:
            left_cats.append(res["left_cat"])
            right_cats.append(res["right_cat"])
        cls_left.update(res["per_class"]["left"])
        cls_right.update(res["per_class"]["right"])
        cls_matched.update(res["per_class"]["matched"])

    n = len(draft_pairs)
    micro_f1 = (
        1.0
        if (n > 0 and total_left == 0 and total_right == 0)
        else (2.0 * total_matched / (total_left + total_right))
        if (total_left + total_right) > 0
        else None
    )
    macro_f1 = (sum(f1_values) / n) if n > 0 else None
    mean_iou = (sum(iou_values) / len(iou_values)) if iou_values else None
    kappa = cohen_kappa(left_cats, right_cats)
    status_rate = (
        sum(1 for a, b in zip(left_cats, right_cats) if a == b) / len(left_cats)
        if left_cats
        else None
    )

    per_class = []
    for cls_name in sorted(set(cls_left) | set(cls_right)):
        lc = cls_left[cls_name]
        rc = cls_right[cls_name]
        mc = cls_matched[cls_name]
        denom = lc + rc
        per_class.append(
            {
                "cls": cls_name,
                "left": lc,
                "right": rc,
                "matched": mc,
                "f1": round((2.0 * mc / denom) if denom > 0 else 1.0, 4),
            }
        )

    summary = {
        "pair_count": n,
        "iou_threshold": iou_thresh,
        "mean_iou": round(mean_iou, 4) if mean_iou is not None else None,
        "micro_f1": round(micro_f1, 4) if micro_f1 is not None else None,
        "macro_f1": round(macro_f1, 4) if macro_f1 is not None else None,
        "cohen_kappa": kappa,
        "status_agreement": round(status_rate, 4) if status_rate is not None else None,
        "per_class": per_class,
    }
    return per_sample, summary
