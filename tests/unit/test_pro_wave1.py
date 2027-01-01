"""Unit tests for v3.0 Wave 1: Capability Matrix, Soft Delete/Trash/Ref-Count Purge, Gallery, Presence, and Admin 1-click Editor."""

import io
import unittest

from PIL import Image

import test_studio

admin = test_studio.admin
a = test_studio.a


def make_png(color, size=(160, 120)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class Wave1ProBackendTests(unittest.TestCase):
    def test_capabilities_matrix_covers_all_six_modalities(self):
        caps = admin.get("/api/capabilities").raise_for_status().json()
        self.assertEqual(
            set(caps.keys()),
            {"detection", "segmentation", "obb", "keypoint", "classification", "pair_detection"},
        )
        self.assertTrue(caps["obb"]["supports_obb_snap"])
        self.assertTrue(caps["pair_detection"]["supports_pair_compare"])
        self.assertIn("coco", caps["keypoint"]["export_formats"])

    def test_soft_delete_restore_and_ref_counted_storage_purge(self):
        # Two projects share the EXACT same image bytes (same sha256)
        shared_png = make_png((77, 155, 211))
        p1 = (
            admin.post(
                "/api/projects",
                json={"name": "UAV_2026", "template": "object_detection", "workflow": "single"},
            )
            .raise_for_status()
            .json()
        )
        p2 = (
            admin.post(
                "/api/projects",
                json={"name": "UAV_Clone", "template": "object_detection", "workflow": "single"},
            )
            .raise_for_status()
            .json()
        )
        pid1, pid2 = p1["id"], p2["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid1}?permanent=true"))
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid2}?permanent=true"))

        admin.post(
            f"/api/projects/{pid1}/upload",
            files=[("files", ("frame_01.png", shared_png, "image/png"))],
        ).raise_for_status()
        admin.post(
            f"/api/projects/{pid2}/upload",
            files=[("files", ("frame_01.png", shared_png, "image/png"))],
        ).raise_for_status()

        # Soft delete p1 -> disappears from default list, appears in include_deleted=true
        del_soft = admin.delete(f"/api/projects/{pid1}").raise_for_status().json()
        self.assertFalse(del_soft["permanent"])
        active_ids = {p["id"] for p in admin.get("/api/projects").raise_for_status().json()}
        self.assertNotIn(pid1, active_ids)
        all_projs = admin.get("/api/projects?include_deleted=true").raise_for_status().json()
        trashed = [p for p in all_projs if p["id"] == pid1][0]
        self.assertIsNotNone(trashed["deleted_at"])

        # Can immediately create a NEW project with the same name 'UAV_2026' (no unique clash!)
        p3 = (
            admin.post(
                "/api/projects",
                json={"name": "UAV_2026", "template": "object_detection", "workflow": "single"},
            )
            .raise_for_status()
            .json()
        )
        self.addCleanup(lambda: admin.delete(f"/api/projects/{p3['id']}?permanent=true"))

        # Restore p1 cleanly
        admin.post(f"/api/projects/{pid1}/restore").raise_for_status()
        active_ids = {p["id"] for p in admin.get("/api/projects").raise_for_status().json()}
        self.assertIn(pid1, active_ids)

        # Permanent purge p1 -> shared image file MUST remain intact because p2 still references it!
        purge1 = admin.delete(f"/api/projects/{pid1}?permanent=true").raise_for_status().json()
        self.assertTrue(purge1["permanent"])
        self.assertEqual(purge1["purged_files"], 0)
        self.assertTrue(
            admin.get("/api/image/frame_01/real", headers={"X-Project": pid2}).is_success
        )

        # Soft delete & restore a sample inside p2
        admin.delete(f"/api/projects/{pid2}/samples/frame_01").raise_for_status()
        trashed_samples = (
            admin.get(f"/api/projects/{pid2}/trash/samples").raise_for_status().json()
        )
        self.assertEqual([s["id"] for s in trashed_samples], ["frame_01"])
        admin.post(
            f"/api/projects/{pid2}/samples/restore", json={"keys": ["frame_01"]}
        ).raise_for_status()

        # Now permanent purge p2 -> ref_count drops to 0 -> storage deletes the orphan image file!
        purge2 = admin.delete(f"/api/projects/{pid2}?permanent=true").raise_for_status().json()
        self.assertEqual(purge2["purged_files"], 1)

    def test_gallery_presence_and_admin_direct_edit(self):
        proj = (
            admin.post(
                "/api/projects",
                json={"name": "Gallery & Admin QA", "template": "object_detection", "workflow": "single"},
            )
            .raise_for_status()
            .json()
        )
        pid = proj["id"]
        self.addCleanup(lambda: admin.delete(f"/api/projects/{pid}?permanent=true"))
        hdr = {"X-Project": pid}

        admin.post(
            f"/api/projects/{pid}/upload",
            files=[("files", ("solo_01.png", make_png((20, 90, 140)), "image/png"))],
        ).raise_for_status()

        # Admin can open & submit an unassigned sample directly (1-click editor!)
        task = admin.get("/api/task/solo_01", headers=hdr).raise_for_status().json()
        draft = dict(task["data"])
        draft["boxes"] = [
            {
                "id": "real-admin-1",
                "side": "real",
                "cls": task["classes"][0],
                "xy": [10, 15, 90, 85],
                "shape": "bbox",
                "source": None,
                "decision": "manual",
            }
        ]
        rev = (
            admin.put("/api/task/solo_01?rev=0&submit=true", headers=hdr, json=draft)
            .raise_for_status()
            .json()
        )
        self.assertEqual(rev, 1)

        # Gallery API returns the submitted overlay & stage == 'done'
        gal = admin.get(f"/api/projects/{pid}/gallery").raise_for_status().json()
        self.assertEqual(len(gal["cards"]), 1)
        card = gal["cards"][0]
        self.assertEqual(card["id"], "solo_01")
        self.assertEqual(card["stage"], "done")
        self.assertEqual(card["box_count"], 1)
        self.assertEqual(len(card["overlays"]), 1)

        # Presence heartbeat detects concurrent viewer
        a.post("/api/presence/solo_01", headers=hdr).raise_for_status()
        ping_admin = admin.post("/api/presence/solo_01", headers=hdr).raise_for_status().json()
        self.assertEqual(ping_admin["active_others"], ["alice"])
        a.delete("/api/presence/solo_01", headers=hdr).raise_for_status()
        ping_after = admin.post("/api/presence/solo_01", headers=hdr).raise_for_status().json()
        self.assertEqual(ping_after["active_others"], [])


if __name__ == "__main__":
    unittest.main()
