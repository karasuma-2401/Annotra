"""Unit tests for Phase 3: Polygon/OBB/Keypoint shapes, CV Exporters (YOLO/COCO/VOC/CSV), and AI predictions import."""

import io
import json
import unittest
import xml.etree.ElementTree as ET
import zipfile

from PIL import Image

import test_studio

a = test_studio.a
admin = test_studio.admin


def make_png(color, size=(200, 100)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class Phase3BackendTests(unittest.TestCase):
    def test_templates_include_phase3_geometries(self):
        templates = admin.get("/api/templates").raise_for_status().json()
        ids = {t["id"] for t in templates}
        self.assertTrue(
            {
                "object_detection",
                "instance_segmentation",
                "oriented_detection",
                "keypoint_detection",
                "image_classification",
                "pair_change_detection",
                "rescuepair_audit",
            }
            <= ids
        )

    def test_polygon_validation_and_coco_yolo_voc_csv_exports(self):
        proj = (
            admin.post(
                "/api/projects",
                json={
                    "name": "Roof Segmentation",
                    "template": "instance_segmentation",
                    "workflow": "single",
                },
            )
            .raise_for_status()
            .json()
        )
        pid = proj["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid}"))
        hdr = {"X-Project": pid}

        up = (
            admin.post(
                f"/api/projects/{pid}/upload",
                files=[("files", ("roof_01.png", make_png((100, 140, 180)), "image/png"))],
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(up["added"], 1)

        admin.post(
            "/api/assign",
            headers=hdr,
            json={"keys": {"roof_01": 0}, "a": "alice", "b": ""},
        ).raise_for_status()

        task = a.get("/api/task/roof_01", headers=hdr).raise_for_status().json()
        first_cls = task["classes"][0]

        # Polygon with fewer than 3 vertices must be rejected (422)
        bad_draft = dict(task["data"])
        bad_draft["boxes"] = [
            {
                "id": "real-poly-bad",
                "side": "real",
                "cls": first_cls,
                "xy": [10, 10, 80, 60],
                "shape": "polygon",
                "points": [[10, 10], [80, 60]],
                "source": None,
                "decision": "manual",
            }
        ]
        bad = a.put(
            "/api/task/roof_01?rev=0&submit=true",
            headers=hdr,
            json=bad_draft,
        )
        self.assertEqual(bad.status_code, 422)

        # Valid 4-vertex polygon succeeds
        good_draft = dict(task["data"])
        good_draft["boxes"] = [
            {
                "id": "real-poly-1",
                "side": "real",
                "cls": first_cls,
                "xy": [20, 10, 120, 70],
                "shape": "polygon",
                "points": [[20, 10], [120, 10], [120, 70], [20, 70]],
                "source": None,
                "decision": "manual",
            }
        ]
        rev = (
            a.put("/api/task/roof_01?rev=0&submit=true", headers=hdr, json=good_draft)
            .raise_for_status()
            .json()
        )
        self.assertEqual(rev, 1)

        # COCO export
        coco = (
            admin.get(f"/api/projects/{pid}/export?format=coco")
            .raise_for_status()
            .json()
        )
        self.assertEqual(len(coco["images"]), 1)
        self.assertEqual(len(coco["annotations"]), 1)
        ann = coco["annotations"][0]
        self.assertEqual(ann["bbox"], [20.0, 10.0, 100.0, 60.0])
        self.assertEqual(ann["segmentation"], [[20.0, 10.0, 120.0, 10.0, 120.0, 70.0, 20.0, 70.0]])
        self.assertAlmostEqual(ann["area"], 6000.0, places=1)

        # YOLO-Seg ZIP export
        yolo_bytes = (
            admin.get(f"/api/projects/{pid}/export?format=yolo")
            .raise_for_status()
            .content
        )
        with zipfile.ZipFile(io.BytesIO(yolo_bytes)) as zf:
            names = set(zf.namelist())
            self.assertIn("data.yaml", names)
            self.assertIn("classes.txt", names)
            self.assertIn("labels/roof_01.txt", names)
            line = zf.read("labels/roof_01.txt").decode("utf-8").strip()
            parts = line.split()
            self.assertEqual(parts[0], "0")
            # 1 class id + 8 normalized coordinates for 4-pt polygon
            self.assertEqual(len(parts), 9)
            self.assertAlmostEqual(float(parts[1]), 20 / 200, places=4)
            self.assertAlmostEqual(float(parts[2]), 10 / 100, places=4)

        # Pascal VOC XML ZIP export
        voc_bytes = (
            admin.get(f"/api/projects/{pid}/export?format=voc")
            .raise_for_status()
            .content
        )
        with zipfile.ZipFile(io.BytesIO(voc_bytes)) as zf:
            xml_text = zf.read("annotations/roof_01.xml").decode("utf-8")
            root = ET.fromstring(xml_text)
            self.assertEqual(root.find("object/name").text, first_cls)
            self.assertEqual(root.find("object/bndbox/xmin").text, "20")

        # CSV export
        csv_text = (
            admin.get(f"/api/projects/{pid}/export?format=csv")
            .raise_for_status()
            .text
        )
        self.assertIn("roof_01", csv_text)
        self.assertIn("polygon", csv_text)

    def test_obb_and_keypoint_exports_and_ai_predictions_import(self):
        # 1. Oriented Bounding Box (OBB)
        proj_obb = (
            admin.post(
                "/api/projects",
                json={
                    "name": "Ship OBB",
                    "template": "oriented_detection",
                    "workflow": "single",
                },
            )
            .raise_for_status()
            .json()
        )
        pid_obb = proj_obb["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid_obb}"))
        hdr_obb = {"X-Project": pid_obb}

        admin.post(
            f"/api/projects/{pid_obb}/upload",
            files=[("files", ("port_01.png", make_png((30, 80, 120)), "image/png"))],
        ).raise_for_status()

        # Import AI predictions JSON with confidence & angle
        obb_cls = proj_obb["schema"]["classes"][0]["name"]
        imp = (
            admin.post(
                f"/api/projects/{pid_obb}/predictions",
                json=[
                    {
                        "sample_id": "port_01",
                        "cls": obb_cls,
                        "xy": [40, 20, 120, 60],
                        "shape": "obb",
                        "angle": 30,
                        "confidence": 0.88,
                    }
                ],
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(imp["updated_samples"], 1)
        self.assertEqual(imp["total_boxes"], 1)

        admin.post(
            "/api/assign",
            headers=hdr_obb,
            json={"keys": {"port_01": 0}, "a": "alice", "b": ""},
        ).raise_for_status()

        task = a.get("/api/task/port_01", headers=hdr_obb).raise_for_status().json()
        self.assertEqual(len(task["data"]["boxes"]), 1)
        ai_box = task["data"]["boxes"][0]
        self.assertEqual(ai_box["shape"], "obb")
        self.assertAlmostEqual(ai_box["angle"], 30.0)
        self.assertAlmostEqual(ai_box["confidence"], 0.88)

        # Accept the AI OBB box and submit
        draft = dict(task["data"])
        draft["boxes"][0]["decision"] = "accepted"
        a.put("/api/task/port_01?rev=0&submit=true", headers=hdr_obb, json=draft).raise_for_status()

        yolo_obb = (
            admin.get(f"/api/projects/{pid_obb}/export?format=yolo")
            .raise_for_status()
            .content
        )
        with zipfile.ZipFile(io.BytesIO(yolo_obb)) as zf:
            parts = zf.read("labels/port_01.txt").decode("utf-8").strip().split()
            # YOLO-OBB: class + 4 rotated corners = 9 tokens
            self.assertEqual(len(parts), 9)
            self.assertEqual(parts[0], "0")

        # 2. Keypoints
        proj_kp = (
            admin.post(
                "/api/projects",
                json={
                    "name": "Landmark KP",
                    "template": "keypoint_detection",
                    "workflow": "single",
                },
            )
            .raise_for_status()
            .json()
        )
        pid_kp = proj_kp["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid_kp}"))
        hdr_kp = {"X-Project": pid_kp}

        admin.post(
            f"/api/projects/{pid_kp}/upload",
            files=[("files", ("kp_01.png", make_png((60, 60, 60)), "image/png"))],
        ).raise_for_status()
        admin.post(
            "/api/assign",
            headers=hdr_kp,
            json={"keys": {"kp_01": 0}, "a": "alice", "b": ""},
        ).raise_for_status()
        kp_task = a.get("/api/task/kp_01", headers=hdr_kp).raise_for_status().json()
        kp_cls = kp_task["classes"][0]
        kp_draft = dict(kp_task["data"])
        kp_draft["boxes"] = [
            {
                "id": "real-kp-1",
                "side": "real",
                "cls": kp_cls,
                "xy": [98, 48, 102, 52],
                "shape": "keypoint",
                "points": [[100, 50]],
                "source": None,
                "decision": "manual",
            }
        ]
        a.put("/api/task/kp_01?rev=0&submit=true", headers=hdr_kp, json=kp_draft).raise_for_status()

        coco_kp = (
            admin.get(f"/api/projects/{pid_kp}/export?format=coco")
            .raise_for_status()
            .json()
        )
        self.assertEqual(coco_kp["annotations"][0]["keypoints"], [100.0, 50.0, 2])
        self.assertEqual(coco_kp["annotations"][0]["num_keypoints"], 1)


if __name__ == "__main__":
    unittest.main()
