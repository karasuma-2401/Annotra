"""Generate CI images only in a fresh checkout."""

from pathlib import Path
import hashlib
import json
from PIL import Image

root = Path("private/fixture")
root.mkdir(parents=True, exist_ok=False)
items = []
for i in range(12):
    mode = ["assisted", "assisted", "independent", "blank"][i % 4]
    item = dict(
        id=f"CI{i}",
        first="A1" if i % 2 == 0 else "A2",
        ontology="legacy-v1",
        mode=mode,
        images={},
        proposals=[],
        instruction="CI",
        split="pilot",
    )
    for side in ("before", "after"):
        path = root / f"{i}-{side}.png"
        Image.new("RGB", (512, 512), (i * 10, 80 if side == "after" else 40, 30)).save(
            path
        )
        item["images"][side] = dict(
            file=path.name, sha256=hashlib.sha256(path.read_bytes()).hexdigest()
        )
    if mode == "assisted":
        item.update(
            method="pair",
            run="ci",
            proposals=[dict(cls="helicopter", side="after", xy=[10, 20, 100, 120])],
        )
    items.append(item)
(root / "manifest.json").write_text(json.dumps(items), encoding="utf8")
