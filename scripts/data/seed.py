"""Create a private, repeatable local fixture from train only."""

import csv
import hashlib
import json
import shutil
import sys
from pathlib import Path

src = Path(sys.argv[1]).resolve()
root = Path("private/fixture")
root.mkdir(parents=True, exist_ok=True)
labels = json.loads((src / "train/annotations.json").read_text(encoding="utf-8-sig"))
pairs = {p["key"]: p for p in labels["pairs"]}
rows = list(csv.DictReader((src / "manifest.csv").open(encoding="utf-8-sig")))
items = []
for row in rows:
    if row["split"] != "train":
        continue
    key = row["id"]
    p = pairs[key]
    if not 1 <= len(p["after_objects"]) <= 5:
        continue
    item = {
        "id": key,
        "ontology": "legacy-v1",
        "first": "A1" if len(items) % 2 == 0 else "A2",
        "mode": ["assisted", "assisted", "independent", "blank"][len(items) % 4],
        "images": {},
        "proposals": [],
        "instruction": "Mẫu thử nội bộ • Không có prompt gốc trong phiên này",
    }
    for side in ("before", "after"):
        path = (src / row[side]).resolve()
        assert path.is_relative_to(src / "train")
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        if sha != row[side + "_sha256"]:
            raise ValueError(key)
        dest = root / (sha + ".png")
        if not dest.exists():
            shutil.copyfile(path, dest)
        item["images"][side] = {"file": dest.name, "sha256": sha}
    if item["mode"] == "assisted":
        for b in p["after_objects"]:
            item["proposals"].append(
                {"side": "after", "cls": b["class_name"], "xy": b["bbox_xyxy"]}
            )
        item.update(method="pair", run="simulated-from-reviewed-boxes")
    items.append(item)
    if len(items) == 12:
        break
if len(items) != 12:
    raise ValueError("Expected 12 training samples")
(root / "manifest.json").write_text(
    json.dumps(items, ensure_ascii=False), encoding="utf8"
)
print("Fixture", len(items))
