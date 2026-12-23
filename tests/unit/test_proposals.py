import json
import unittest
from pathlib import Path

from backend.domain.model import load_project
from scripts.data.proposals import attach


class ReportTests(unittest.TestCase):
    def test_import(self):
        _, items = load_project(Path("private/fixture/manifest.json"))
        item = next(i for i in items.values() if i["mode"] == "assisted")
        w, h = item["images"]["after"]["size"]
        box = {"x_min": 1, "y_min": 2, "x_max": 10, "y_max": 20}
        obj = {"label": "helicopter", "box": box, "confidence": 0.8}
        report = dict(
            stem=item["id"],
            image_width=w,
            image_height=h,
            matching={"refined_rescue_objects": [obj]},
            **{k + "_sha256": v["sha256"] for k, v in item["images"].items()},
        )
        raw = json.dumps(report).encode()
        result = attach(item, raw, "fixture")
        self.assertEqual(result["proposals"][0]["xy"], [1, 2, 10, 20])
        for change in [
            {"stem": "other"},
            {"mode": "after_only"},
            {"after_sha256": None},
            {"image_width": w + 1},
        ]:
            with self.assertRaises(ValueError):
                attach(item, json.dumps(dict(report, **change)).encode(), "fixture")
        with self.assertRaises(ValueError):
            attach(dict(item, mode="independent"), raw, "fixture")
        box["x_max"] = w + 1
        with self.assertRaises(ValueError):
            attach(item, json.dumps(report).encode(), "fixture")
