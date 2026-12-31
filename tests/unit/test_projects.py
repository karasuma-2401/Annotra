"""Unit tests for Phase 2 multi-project registry, dynamic schemas, web upload, and solo workflow."""

import io
import unittest
import zipfile

from PIL import Image

import test_studio

a = test_studio.a
admin = test_studio.admin
fresh = test_studio.fresh


def make_png(color, size=(120, 90)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class MultiProjectTests(unittest.TestCase):
    def test_single_step_object_detection_end_to_end(self):
        templates = admin.get("/api/templates").raise_for_status().json()
        ids = {t["id"] for t in templates}
        self.assertTrue(
            {"object_detection", "image_classification", "pair_change_detection", "rescuepair_audit"}
            <= ids
        )

        # Create a custom single-step Object Detection project with custom classes and 1 optional attribute
        proj = (
            admin.post(
                "/api/projects",
                json={
                    "name": "Defect Detection",
                    "description": "Single-step QA",
                    "template": "object_detection",
                    "workflow": "single",
                    "schema": {
                        "template": "object_detection",
                        "task_type": "detection",
                        "image_layout": "single",
                        "multi_label": False,
                        "classes": [
                            {"name": "scratch", "color": "#f46873"},
                            {"name": "dent", "color": "#f0b429"},
                        ],
                        "object_attributes": [
                            {
                                "key": "severity",
                                "label": "Severity",
                                "type": "select",
                                "options": ["low", "high"],
                                "required": True,
                                "applies_to_side": "all",
                            }
                        ],
                        "sample_attributes": [],
                        "require_scan": False,
                        "require_step2_reason": False,
                    },
                },
            )
            .raise_for_status()
            .json()
        )
        pid = proj["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid}"))
        hdr = {"X-Project": pid}

        # Upload 2 PNGs directly
        up = (
            admin.post(
                f"/api/projects/{pid}/upload",
                files=[
                    ("files", ("part_01.png", make_png((200, 40, 40)), "image/png")),
                    ("files", ("part_02.png", make_png((40, 200, 40)), "image/png")),
                ],
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(up["added"], 2)
        self.assertEqual(up["keys"], ["part_01", "part_02"])

        # Auto-assign in single-step mode assigns only slot a (b == "")
        plan = admin.get("/api/plan", headers=hdr).raise_for_status().json()
        self.assertEqual(len(plan["rows"]), 2)
        self.assertTrue(all(r["b"] == "" for r in plan["rows"]))

        # Assign manually to alice (single-step: no second person required!)
        self.assertTrue(
            admin.post(
                "/api/assign",
                headers=hdr,
                json={"keys": {"part_01": 0}, "a": "alice", "b": ""},
            ).is_success
        )

        # Alice sees the new project in her project list and opens part_01
        alice_projects = a.get("/api/projects").raise_for_status().json()
        self.assertTrue(any(p["id"] == pid for p in alice_projects))
        q = a.get("/api", headers=hdr).raise_for_status().json()
        self.assertEqual(q["workflow"], "single")
        self.assertEqual([t["id"] for t in q["tasks"]], ["part_01"])

        task = a.get("/api/task/part_01", headers=hdr).raise_for_status().json()
        self.assertFalse(task["is_legacy"])
        self.assertEqual(task["classes"], ["scratch", "dent"])
        self.assertEqual(task["sizes"], {"real": [120, 90]})
        self.assertTrue(a.get("/api/image/part_01/real", headers=hdr).is_success)

        # Missing required custom attribute 'severity' must fail submit with 422
        draft = task["data"]
        draft["boxes"] = [
            {
                "id": "real-1",
                "side": "real",
                "cls": "scratch",
                "xy": [10, 10, 50, 50],
                "source": None,
                "decision": "manual",
                "attrs": {},
            }
        ]
        self.assertEqual(
            a.put(
                "/api/task/part_01",
                headers=hdr,
                json=draft,
                params={"rev": 0, "submit": True},
            ).status_code,
            422,
        )

        # Providing required custom attribute succeeds immediately without RescuePair fields
        draft["boxes"][0]["attrs"] = {"severity": "high"}
        self.assertTrue(
            a.put(
                "/api/task/part_01",
                headers=hdr,
                json=draft,
                params={"rev": 0, "submit": True},
            ).is_success
        )

        # Release & personal export both work for single-step dynamic project
        rel = admin.get("/api/release", headers=hdr).raise_for_status().json()
        self.assertEqual(len(rel["records"]), 1)
        self.assertEqual(rel["incomplete"], 1)
        self.assertEqual(rel["records"][0]["label"]["objects"][0]["attributes"]["severity"], "high")
        exp = a.get("/api/export", headers=hdr).raise_for_status().json()
        self.assertEqual(len(exp["records"]), 1)

    def test_classification_and_zip_pair_upload(self):
        # 1. Image Classification project
        clf = (
            admin.post(
                "/api/projects",
                json={
                    "name": "Weather Tags",
                    "template": "image_classification",
                    "workflow": "single",
                },
            )
            .raise_for_status()
            .json()
        )
        cid = clf["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{cid}"))
        chdr = {"X-Project": cid}
        admin.post(
            f"/api/projects/{cid}/upload",
            files=[("files", ("sky.png", make_png((50, 120, 220)), "image/png"))],
        ).raise_for_status()
        admin.post(
            "/api/assign", headers=chdr, json={"keys": {"sky": 0}, "a": "alice", "b": ""}
        ).raise_for_status()
        task = a.get("/api/task/sky", headers=chdr).raise_for_status().json()
        # Submit with empty labels must fail
        self.assertEqual(
            a.put("/api/task/sky", headers=chdr, json=task["data"], params={"rev": 0, "submit": True}).status_code,
            422,
        )
        task["data"]["labels"] = ["positive"]
        self.assertTrue(
            a.put("/api/task/sky", headers=chdr, json=task["data"], params={"rev": 0, "submit": True}).is_success
        )
        exp = a.get("/api/export", headers=chdr).raise_for_status().json()
        self.assertEqual(exp["records"][0]["label"]["labels"], ["positive"])

        # 2. Pair Change Detection ZIP upload auto-pairing before/after
        pair = (
            admin.post(
                "/api/projects",
                json={
                    "name": "Satellite Changes",
                    "template": "pair_change_detection",
                    "workflow": "two_step",
                },
            )
            .raise_for_status()
            .json()
        )
        pid = pair["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid}"))
        zbuf = io.BytesIO()
        with zipfile.ZipFile(zbuf, "w") as zf:
            zf.writestr("scene01_before.png", make_png((20, 20, 20)))
            zf.writestr("scene01_after.png", make_png((220, 220, 20)))
            zf.writestr("orphan.png", make_png((80, 80, 80)))
        res = (
            admin.post(
                f"/api/projects/{pid}/upload",
                files=[("files", ("pairs.zip", zbuf.getvalue(), "application/zip"))],
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(res["added"], 1)
        self.assertEqual(res["keys"], ["scene01"])
        self.assertEqual(res["unpaired"], ["orphan.png"])
        # Non-admin cannot create or delete projects
        self.assertEqual(a.post("/api/projects", json={"name": "Nope"}).status_code, 403)
        self.assertEqual(fresh().get("/api/projects").status_code, 401)
