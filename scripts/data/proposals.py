"""Import pair reports for an isolated training pilot. Never modify the source."""

import argparse
import json
from pathlib import Path

from backend.domain.model import digest, load_project, parse_manifest


def attach(item, raw, run):
    report = json.loads(raw)
    if item["mode"] != "assisted" or item["method"] != "pair":
        raise ValueError("Expected assisted pair")
    if (
        not run.strip()
        or run == "simulated-from-reviewed-boxes"
        or report.get("mode", "pair") != "pair"
        or report.get("status", "ok") != "ok"
        or report["stem"] != item["id"]
        or [report["image_width"], report["image_height"]]
        != list(item["images"]["after"]["size"])
    ):
        raise ValueError("Report mismatch")
    for side in ("before", "after"):
        expected = item["images"][side]["sha256"]
        if report.get(side + "_sha256") != expected:
            raise ValueError(
                "Provide verified before_sha256 and after_sha256 from the inference run"
            )
    boxes = []
    for obj in report["matching"]["refined_rescue_objects"]:
        xy = [obj["box"][k] for k in ("x_min", "y_min", "x_max", "y_max")]
        if (
            not all(type(v) in (int, float) for v in xy)
            or not 0 <= obj["confidence"] <= 1
        ):
            raise ValueError("Invalid detection")
        boxes.append(
            {
                "side": "after",
                "cls": obj["label"],
                "xy": xy,
                "confidence": obj["confidence"],
            }
        )
    result = dict(item, run=run, report_sha256=digest(raw), proposals=boxes)
    parse_manifest(json.dumps([result]).encode())
    return result


def convert(manifest, folder, run, output):
    if manifest.resolve().parent != output.resolve().parent:
        raise ValueError("Output must be beside source manifest")
    _, items = load_project(manifest)
    count = 0
    for key, item in items.items():
        if item["mode"] != "assisted":
            continue
        path = (folder / (key + ".json")).resolve()
        if path.parent != folder.resolve():
            raise ValueError("Invalid report path")
        items[key] = attach(item, path.read_bytes(), run)
        count += 1
    if not count:
        raise ValueError("No reports imported")
    with output.open("x", encoding="utf8") as stream:
        json.dump(list(items.values()), stream, ensure_ascii=False)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("manifest", type=Path)
    cli.add_argument("reports", type=Path)
    cli.add_argument("run")
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    convert(args.manifest, args.reports, args.run, args.output)
