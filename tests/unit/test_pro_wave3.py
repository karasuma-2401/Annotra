"""Unit tests for Annotra v3.0 Wave 3: Data Engine, Dataset Health, Group-Aware Split,
Manifest Snapshots, COCO/YOLO Import, Error Analysis (FP/FN), SAM Segment, and Scoped API Tokens."""

from __future__ import annotations

import io
import json
import unittest
import zipfile

from PIL import Image, ImageDraw

import test_studio
from backend.domain.data_engine import (
    compute_group_split,
    compute_image_quality,
    extract_group_key,
)

admin = test_studio.admin


def _textured_png(seed_color=(40, 120, 200), size=(240, 180), draw_box=True) -> bytes:
    im = Image.new("RGB", size, seed_color)
    if draw_box:
        d = ImageDraw.Draw(im)
        for i in range(0, size[0], 12):
            d.line([(i, 0), (i, size[1])], fill=(255, 255, 255), width=1)
        d.rectangle([60, 45, 175, 135], fill=(220, 70, 50), outline=(10, 10, 10), width=3)
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def _flat_png(color=(10, 10, 10), size=(200, 150)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class ProWave3Test(unittest.TestCase):
    def test_image_quality_blur_exposure_and_group_split_no_leakage(self):
        dark_flat = compute_image_quality(_flat_png((10, 10, 10)))
        self.assertIn("blurry", dark_flat["flags"])
        self.assertIn("too_dark", dark_flat["flags"])
        self.assertEqual(len(dark_flat["dhash"]), 16)

        sharp = compute_image_quality(_textured_png((40, 120, 200)))
        self.assertNotIn("blurry", sharp["flags"])
        self.assertNotIn("too_dark", sharp["flags"])

        # Group-aware split MUST keep videoA frames in the same split
        keys = [
            "videoA_001", "videoA_002", "videoA_003",
            "videoB_001", "videoB_002",
            "videoC_001", "videoC_002",
            "videoD_001", "videoD_002",
        ]
        self.assertEqual(extract_group_key("videoA_001", "prefix"), "videoa")
        splits = compute_group_split(keys, group_by="prefix", seed=7)
        group_to_split = {}
        for sname, skeys in splits.items():
            for k in skeys:
                g = extract_group_key(k, "prefix")
                if g in group_to_split:
                    self.assertEqual(group_to_split[g], sname, f"Data leakage on group {g}")
                group_to_split[g] = sname

    def test_health_import_snapshots_split_error_analysis_and_sam(self):
        proj = (
            admin.post(
                "/api/projects",
                json={"name": "Wave3 Data Engine", "template": "object_detection", "workflow": "single"},
            )
            .raise_for_status()
            .json()
        )
        pid = proj["id"]

        # Upload 4 images: 2 near-duplicates (vid1_001, vid1_002), 1 dark blurry (vid2_001), 1 sharp (vid3_001)
        sharp_img = _textured_png((40, 120, 200))
        files = [
            ("files", ("vid1_001.png", sharp_img, "image/png")),
            ("files", ("vid1_002.png", _textured_png((42, 122, 202)), "image/png")),
            ("files", ("vid2_001.png", _flat_png((12, 12, 12)), "image/png")),
            ("files", ("vid3_001.png", _textured_png((190, 140, 50)), "image/png")),
        ]
        up = admin.post(f"/api/projects/{pid}/upload", files=files).raise_for_status().json()
        self.assertEqual(up["added"], 4)

        # 1. Import existing COCO annotations
        coco_payload = {
            "images": [
                {"id": 1, "file_name": "vid1_001.png", "width": 240, "height": 180},
                {"id": 2, "file_name": "vid3_001.png", "width": 240, "height": 180},
            ],
            "categories": [
                {"id": 1, "name": "person"},
                {"id": 2, "name": "vehicle"},
            ],
            "annotations": [
                {"id": 1, "image_id": 1, "category_id": 1, "bbox": [60, 45, 115, 90]},
                {"id": 2, "image_id": 2, "category_id": 2, "bbox": [20, 20, 40, 40]},
            ],
        }
        imp = (
            admin.post(
                f"/api/projects/{pid}/import-annotations",
                files={"file": ("coco.json", json.dumps(coco_payload).encode(), "application/json")},
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(imp["imported_samples"], 2)
        self.assertEqual(imp["imported_boxes"], 2)

        # 2. Import YOLO ZIP annotations onto vid1_002
        ybuf = io.BytesIO()
        with zipfile.ZipFile(ybuf, "w") as zf:
            zf.writestr("classes.txt", "person\nvehicle\nobject\n")
            zf.writestr("labels/vid1_002.txt", "0 0.5 0.5 0.4 0.4\n")
        yimp = (
            admin.post(
                f"/api/projects/{pid}/import-annotations",
                files={"file": ("yolo.zip", ybuf.getvalue(), "application/zip")},
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(yimp["imported_samples"], 1)
        self.assertEqual(yimp["imported_boxes"], 1)

        # 3. Dataset Health reflects classes, quality flags, near-duplicates, and COCO sizes
        health = admin.get(f"/api/projects/{pid}/health").raise_for_status().json()
        self.assertEqual(health["summary"]["total_samples"], 4)
        self.assertEqual(health["summary"]["labeled_samples"], 3)
        self.assertEqual(health["summary"]["total_annotations"], 3)
        self.assertIn("vid2_001", health["quality"]["blurry"])
        self.assertIn("vid2_001", health["quality"]["too_dark"])
        self.assertTrue(len(health["quality"]["near_duplicates"]) >= 1)
        self.assertIn("size_buckets", health["modality_metrics"])

        # 4. Group-aware Split Export (YOLO ZIP)
        sp_resp = admin.get(
            f"/api/projects/{pid}/export-split?format=yolo&group_by=prefix&train=0.5&val=0.25&test=0.25"
        ).raise_for_status()
        with zipfile.ZipFile(io.BytesIO(sp_resp.content)) as zf:
            names = zf.namelist()
            self.assertIn("data.yaml", names)
            self.assertIn("split_manifest.json", names)
            sm = json.loads(zf.read("split_manifest.json"))
            # vid1_001 and vid1_002 share prefix 'vid1' -> must be in the same split
            s_of_1 = next(k for k, v in sm["splits"].items() if "vid1_001" in v)
            s_of_2 = next(k for k, v in sm["splits"].items() if "vid1_002" in v)
            self.assertEqual(s_of_1, s_of_2)

        # 5. Manifest-only Snapshot (create, list, export json & coco, delete)
        snap = (
            admin.post(
                f"/api/projects/{pid}/snapshots",
                json={"name": "v1.0-baseline", "notes": "First freeze", "group_by": "prefix"},
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(snap["sample_count"], 4)
        self.assertEqual(snap["box_count"], 3)
        snaps = admin.get(f"/api/projects/{pid}/snapshots").raise_for_status().json()
        self.assertEqual(len(snaps), 1)
        snap_json = (
            admin.get(f"/api/projects/{pid}/snapshots/{snap['id']}/export?format=json")
            .raise_for_status()
            .json()
        )
        self.assertEqual(len(snap_json["samples"]), 4)
        admin.delete(f"/api/projects/{pid}/snapshots/{snap['id']}").raise_for_status()

        # 6. Error Analysis (TP / FP / FN)
        preds = [
            # Exact match on vid1_001 -> TP
            {"sample_id": "vid1_001", "side": "real", "cls": "person", "xy": [62, 46, 174, 134], "confidence": 0.92},
            # Spurious prediction on vid1_001 -> FP
            {"sample_id": "vid1_001", "side": "real", "cls": "vehicle", "xy": [5, 5, 30, 30], "confidence": 0.8},
            # vid3_001 GT vehicle missed -> FN
        ]
        ea = (
            admin.post(
                f"/api/projects/{pid}/error-analysis",
                json={"predictions": preds, "iou_thresh": 0.5, "conf_thresh": 0.25},
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(ea["summary"]["tp"], 1)
        self.assertEqual(ea["summary"]["fp"], 1)
        self.assertEqual(ea["summary"]["fn"], 2)  # vid1_002 + vid3_001

        # 7. SAM Interactive Segment (local contour fallback)
        sam = (
            admin.post(
                f"/api/projects/{pid}/sam-segment/vid1_001",
                json={"side": "real", "x": 0.5, "y": 0.5, "tolerance": 30},
            )
            .raise_for_status()
            .json()
        )
        self.assertGreaterEqual(len(sam["points"]), 3)
        self.assertEqual(sam["size"], [240, 180])

    def test_scoped_personal_api_tokens(self):
        # Create read_only token as admin
        ro = (
            admin.post(
                "/api/tokens",
                json={"name": "Train Pipeline RO", "scope": "read_only"},
            )
            .raise_for_status()
            .json()
        )
        self.assertTrue(ro["token"].startswith("atr_"))
        raw_ro = ro["token"]

        # Token list MUST NOT expose raw token or hash
        listed = admin.get("/api/tokens").raise_for_status().json()
        found = next(t for t in listed if t["id"] == ro["id"])
        self.assertNotIn("token", found)
        self.assertNotIn("token_hash", found)

        # Fresh unauthenticated client using Bearer read_only token
        from fastapi.testclient import TestClient
        from backend.server import app

        c = TestClient(app)
        hdrs = {"Authorization": f"Bearer {raw_ro}"}
        # GET succeeds
        self.assertEqual(c.get("/api/projects", headers=hdrs).status_code, 200)
        # POST blocked with 403 by read_only scope!
        mut = c.post(
            "/api/projects",
            headers=hdrs,
            json={"name": "Should Fail", "template": "object_detection", "workflow": "single"},
        )
        self.assertEqual(mut.status_code, 403)

        # Create read_write token -> POST succeeds
        rw = (
            admin.post(
                "/api/tokens",
                json={"name": "Uploader RW", "scope": "read_write"},
            )
            .raise_for_status()
            .json()
        )
        rw_hdrs = {"Authorization": f"Bearer {rw['token']}"}
        created = c.post(
            "/api/projects",
            headers=rw_hdrs,
            json={"name": "Created Via PAT", "template": "object_detection", "workflow": "single"},
        )
        self.assertEqual(created.status_code, 200, created.text)

        # Revoke both tokens -> immediate 401
        admin.delete(f"/api/tokens/{ro['id']}").raise_for_status()
        admin.delete(f"/api/tokens/{rw['id']}").raise_for_status()
        self.assertEqual(c.get("/api/projects", headers=hdrs).status_code, 401)


if __name__ == "__main__":
    unittest.main()
