"""Unit tests for Phase 4: Scientific IAA consensus metrics (IoU, Box F1, Cohen's Kappa) and Demo Sandbox seeder."""

import io
import unittest

from PIL import Image

from backend.domain.iaa import aggregate_iaa, box_iou, cohen_kappa, compute_pair_iaa
from backend.services.demo_seed import ensure_demo_sandbox
import backend.api.team as team_mod
import backend.server as server_mod
import test_studio

a = test_studio.a
b = test_studio.b
admin = test_studio.admin


def make_png(color, size=(200, 100)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class Phase4IaaAndDemoTests(unittest.TestCase):
    def test_pure_iaa_math_iou_f1_and_kappa(self):
        self.assertAlmostEqual(box_iou([0, 0, 10, 10], [0, 0, 10, 10]), 1.0)
        self.assertAlmostEqual(box_iou([0, 0, 10, 10], [20, 20, 30, 30]), 0.0)
        self.assertAlmostEqual(box_iou([0, 0, 10, 10], [5, 0, 15, 10]), 1 / 3, places=4)

        left = {
            "status": "success",
            "boxes": [
                {"side": "real", "cls": "person", "xy": [10, 10, 50, 50], "decision": "manual"},
                {"side": "real", "cls": "vehicle", "xy": [60, 10, 120, 50], "decision": "manual"},
            ],
        }
        right = {
            "status": "success",
            "boxes": [
                # Near-identical person box (IoU ~0.82 >= 0.5)
                {"side": "real", "cls": "person", "xy": [12, 10, 52, 50], "decision": "manual"},
                # Unmatched extra box
                {"side": "real", "cls": "person", "xy": [140, 20, 180, 60], "decision": "manual"},
            ],
        }
        pair = compute_pair_iaa(left, right, iou_thresh=0.5)
        self.assertEqual(pair["matched"], 1)
        self.assertAlmostEqual(pair["f1"], 0.5, places=4)
        self.assertGreater(pair["mean_iou"], 0.8)
        self.assertTrue(pair["status_agree"])

        # Cohen's kappa on perfect vs partial agreement
        self.assertAlmostEqual(cohen_kappa(["a", "b", "a", "b"], ["a", "b", "a", "b"]), 1.0)
        partial = cohen_kappa(["a", "a", "b", "b"], ["a", "b", "b", "b"])
        self.assertIsNotNone(partial)
        self.assertAlmostEqual(partial, 0.5, places=4)

        per_sample, summary = aggregate_iaa([("s1", left, right)])
        self.assertEqual(summary["pair_count"], 1)
        self.assertAlmostEqual(summary["micro_f1"], 0.5, places=4)
        self.assertEqual(per_sample["s1"]["matched"], 1)

    def test_insights_returns_iaa_for_consensus_project(self):
        proj = (
            admin.post(
                "/api/projects",
                json={
                    "name": "Consensus IAA QA",
                    "template": "object_detection",
                    "workflow": "consensus",
                },
            )
            .raise_for_status()
            .json()
        )
        pid = proj["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid}"))
        hdr = {"X-Project": pid}

        admin.post(
            f"/api/projects/{pid}/upload",
            files=[("files", ("scene_01.png", make_png((90, 120, 150)), "image/png"))],
        ).raise_for_status()

        admin.post(
            "/api/assign",
            headers=hdr,
            json={"keys": {"scene_01": 0}, "a": "alice", "b": "bob"},
        ).raise_for_status()

        # Both alice and bob submit independent labels
        ta = a.get("/api/task/scene_01", headers=hdr).raise_for_status().json()
        cls_name = ta["classes"][0]
        da = dict(ta["data"])
        da["boxes"] = [
            {
                "id": "real-a1",
                "side": "real",
                "cls": cls_name,
                "xy": [20, 20, 100, 80],
                "source": None,
                "decision": "manual",
            }
        ]
        a.put("/api/task/scene_01?rev=0&submit=true", headers=hdr, json=da).raise_for_status()

        tb = b.get("/api/task/scene_01", headers=hdr).raise_for_status().json()
        db_draft = dict(tb["data"])
        db_draft["boxes"] = [
            {
                "id": "real-b1",
                "side": "real",
                "cls": cls_name,
                "xy": [24, 20, 100, 80],
                "source": None,
                "decision": "manual",
            }
        ]
        b.put("/api/task/scene_01?rev=0&submit=true", headers=hdr, json=db_draft).raise_for_status()

        ins = admin.get("/api/insights", headers=hdr).raise_for_status().json()
        self.assertEqual(len(ins["comparisons"]), 1)
        self.assertEqual(ins["iaa"]["pair_count"], 1)
        self.assertAlmostEqual(ins["iaa"]["micro_f1"], 1.0, places=4)
        self.assertGreater(ins["iaa"]["mean_iou"], 0.9)
        self.assertAlmostEqual(ins["comparisons"][0]["iaa"]["f1"], 1.0, places=4)

    def test_demo_sandbox_seeder_is_idempotent(self):
        first = ensure_demo_sandbox(
            server_mod.db,
            server_mod.projects,
            team_mod.accounts,
            team_mod.jobs,
            team_mod.ph,
        )
        self.assertEqual(len(first["projects"]), 3)
        self.assertEqual(len(first["created_projects"]), 3)

        # Clean up seeded demo projects after test
        for pid in first["projects"]:
            self.addCleanup(lambda p=pid: admin.delete(f"/api/projects/{p}"))

        # Calling again must not duplicate any demo projects
        second = ensure_demo_sandbox(
            server_mod.db,
            server_mod.projects,
            team_mod.accounts,
            team_mod.jobs,
            team_mod.ph,
        )
        self.assertEqual(second["created_projects"], [])
        self.assertEqual(second["projects"], first["projects"])

    def test_short_password_1_to_8_chars_works(self):
        code = (
            admin.post("/api/members", json={"name": "shortpw", "role": "both"})
            .raise_for_status()
            .json()["code"]
        )
        client = test_studio.fresh()
        # Activate with 8-char password '12345678'
        self.assertTrue(
            client.post(
                "/api/login",
                json={"name": "shortpw", "password": "12345678", "invite": code},
            ).is_success
        )
        # Change password to a short 4-char password '1234'
        self.assertTrue(
            client.post(
                "/api/password",
                json={"current": "12345678", "replacement": "1234"},
            ).is_success
        )
        # Log in again with '1234'
        self.assertTrue(
            client.post(
                "/api/login",
                json={"name": "shortpw", "password": "1234"},
            ).is_success
        )


if __name__ == "__main__":
    unittest.main()
