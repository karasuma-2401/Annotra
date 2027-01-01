"""Unit tests for Annotra v3.0 Wave 2 (Guidelines, Pinned Comments, Sample Tags, QA Queue)."""

from __future__ import annotations

import io
import unittest
from PIL import Image

import test_studio

admin = test_studio.admin


def _png_bytes(color=(30, 120, 210), size=(240, 180)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class ProWave2Test(unittest.TestCase):
    def setUp(self):
        self.admin = admin

    def _create_project(self, name: str, workflow: str = "single", template: str = "object_detection") -> dict:
        r = self.admin.post(
            "/api/projects",
            json={"name": name, "template": template, "workflow": workflow},
        )
        self.assertEqual(r.status_code, 200, r.text)
        proj = r.json()
        up = self.admin.post(
            f"/api/projects/{proj['id']}/upload",
            files=[("files", ("scene_a.png", _png_bytes((20, 90, 180)), "image/png"))],
        )
        self.assertEqual(up.status_code, 200, up.text)
        return proj

    def test_guidelines_update_and_task_payload(self):
        proj = self._create_project("Wave2 Guidelines Proj")
        pid = proj["id"]
        md = "# Quy tắc gán nhãn\n- Kẻ sát biên vật thể.\n- Dùng thẻ `hard_case`."
        r = self.admin.put(
            f"/api/projects/{pid}/guidelines",
            json={"guidelines": md},
        )
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["guidelines"], md)

        # Admin opens task and receives guidelines in payload
        task_r = self.admin.get("/api/task/scene_a", headers={"X-Project": pid})
        self.assertEqual(task_r.status_code, 200, task_r.text)
        self.assertEqual(task_r.json()["guidelines"], md)

    def test_pinned_comments_crud_and_permissions(self):
        proj = self._create_project("Wave2 Comments Proj")
        pid = proj["id"]

        # Create pinned comment
        c1 = self.admin.post(
            f"/api/projects/{pid}/samples/scene_a/comments",
            json={"side": "real", "x": 0.42, "y": 0.65, "body": "Kiểm tra lại vật thể góc phải"},
        )
        self.assertEqual(c1.status_code, 200, c1.text)
        cid = c1.json()["id"]
        self.assertFalse(c1.json()["resolved"])
        self.assertAlmostEqual(c1.json()["x"], 0.42, places=3)

        # List comments
        lst = self.admin.get(f"/api/projects/{pid}/samples/scene_a/comments")
        self.assertEqual(lst.status_code, 200)
        self.assertEqual(len(lst.json()), 1)

        # Gallery reflects open_comments = 1
        gal = self.admin.get(f"/api/projects/{pid}/gallery").json()
        self.assertEqual(gal["cards"][0]["open_comments"], 1)

        # Resolve comment
        patched = self.admin.patch(
            f"/api/projects/{pid}/comments/{cid}",
            json={"resolved": True},
        )
        self.assertEqual(patched.status_code, 200)
        self.assertTrue(patched.json()["resolved"])
        self.assertEqual(patched.json()["resolved_by"], "admin")

        # Delete comment
        deleted = self.admin.delete(f"/api/projects/{pid}/comments/{cid}")
        self.assertEqual(deleted.status_code, 200)
        lst2 = self.admin.get(f"/api/projects/{pid}/samples/scene_a/comments").json()
        self.assertEqual(lst2, [])

    def test_sample_tags_and_workflow_aware_qa_queue(self):
        # Single-step project: supports_iaa MUST be False
        proj = self._create_project("Wave2 Single QA", workflow="single")
        pid = proj["id"]

        # Set tags
        tr = self.admin.put(
            f"/api/projects/{pid}/samples/scene_a/tags",
            json={"tags": ["hard_case", "blurry", "hard_case"]},
        )
        self.assertEqual(tr.status_code, 200, tr.text)
        self.assertEqual(tr.json()["tags"], ["blurry", "hard_case"])

        # Task payload & gallery both carry tags
        task_r = self.admin.get("/api/task/scene_a", headers={"X-Project": pid}).json()
        self.assertEqual(task_r["tags"], ["blurry", "hard_case"])
        gal = self.admin.get(f"/api/projects/{pid}/gallery").json()
        self.assertEqual(gal["cards"][0]["tags"], ["blurry", "hard_case"])

        # QA Queue on single workflow -> supports_iaa is False
        qa = self.admin.get(f"/api/projects/{pid}/qa-queue").json()
        self.assertFalse(qa["supports_iaa"])
        self.assertEqual(qa["counts"]["total"], 1)

        # QA Return creates comment & adds needs_rework tag
        ret = self.admin.post(
            f"/api/projects/{pid}/qa-action/scene_a",
            json={"action": "return", "reason": "Thiếu đối tượng", "side": "real"},
        )
        self.assertEqual(ret.status_code, 200, ret.text)
        self.assertIn("needs_rework", ret.json()["tags"])
        self.assertIsNotNone(ret.json()["comment"])

        qa_after_ret = self.admin.get(f"/api/projects/{pid}/qa-queue").json()
        self.assertEqual(qa_after_ret["counts"]["needs_rework"], 1)
        self.assertEqual(qa_after_ret["counts"]["open_comments"], 1)

        # QA Approve replaces needs_rework with qa_approved
        app = self.admin.post(
            f"/api/projects/{pid}/qa-action/scene_a",
            json={"action": "approve", "side": "real"},
        )
        self.assertEqual(app.status_code, 200, app.text)
        self.assertIn("qa_approved", app.json()["tags"])
        self.assertNotIn("needs_rework", app.json()["tags"])

        # Consensus project: supports_iaa MUST be True
        cproj = self._create_project("Wave2 Consensus QA", workflow="consensus")
        cqa = self.admin.get(f"/api/projects/{cproj['id']}/qa-queue").json()
        self.assertTrue(cqa["supports_iaa"])


if __name__ == "__main__":
    unittest.main()
