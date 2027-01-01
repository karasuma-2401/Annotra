"""Unit tests for full CRUD: Project update/delete, Sample delete, Member role update/delete, and Unassign."""

import io
import unittest

from PIL import Image

import test_studio

admin = test_studio.admin
fresh = test_studio.fresh


def make_png(color, size=(120, 90)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class FullCrudTests(unittest.TestCase):
    def test_project_sample_member_and_unassign_crud(self):
        # 1. Create a temporary member, activate with short password, update role
        inv = (
            admin.post("/api/members", json={"name": "cruduser", "role": "annotator"})
            .raise_for_status()
            .json()
        )
        u = fresh()
        u.post(
            "/api/login",
            json={"name": "cruduser", "password": "12345678", "invite": inv["code"]},
        ).raise_for_status()

        upd_role = (
            admin.patch("/api/members/cruduser", json={"role": "both"})
            .raise_for_status()
            .json()
        )
        self.assertEqual(upd_role["role"], "both")

        # 2. Create custom project and upload 3 samples
        proj = (
            admin.post(
                "/api/projects",
                json={
                    "name": "CRUD Test Project",
                    "template": "object_detection",
                    "workflow": "single",
                },
            )
            .raise_for_status()
            .json()
        )
        pid = proj["id"]
        hdr = {"X-Project": pid}

        up = (
            admin.post(
                f"/api/projects/{pid}/upload",
                files=[
                    ("files", ("s1.png", make_png((10, 20, 30)), "image/png")),
                    ("files", ("s2.png", make_png((40, 50, 60)), "image/png")),
                    ("files", ("s3.png", make_png((70, 80, 90)), "image/png")),
                ],
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(up["added"], 3)

        # 3. Update project name, workflow, and classes
        patched = (
            admin.patch(
                f"/api/projects/{pid}",
                json={
                    "name": "CRUD Renamed",
                    "description": "Updated desc",
                    "workflow": "single",
                    "schema": {
                        **proj["schema"],
                        "classes": [
                            {"name": "alpha", "color": "#f0b429"},
                            {"name": "beta", "color": "#2ec4b6"},
                        ],
                    },
                },
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(patched["name"], "CRUD Renamed")
        self.assertEqual(len(patched["schema"]["classes"]), 2)

        # 4. Assign s1 & s2 to cruduser; deleting member must be blocked (409) while assigned
        admin.post(
            "/api/assign",
            headers=hdr,
            json={"keys": {"s1": 0, "s2": 0}, "a": "cruduser", "b": ""},
        ).raise_for_status()
        self.assertEqual(admin.delete("/api/members/cruduser").status_code, 409)

        # 5. Unassign s1 & s2 cleanly
        un = (
            admin.post(
                "/api/unassign",
                headers=hdr,
                json={"keys": {"s1": 1, "s2": 1}},
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(un["unassigned"], 2)

        # Now cruduser has 0 jobs and 0 revisions -> DELETE succeeds!
        admin.delete("/api/members/cruduser").raise_for_status()

        # 6. Delete single sample s1 and batch delete s2 & s3
        d1 = (
            admin.delete(f"/api/projects/{pid}/samples/s1")
            .raise_for_status()
            .json()
        )
        self.assertEqual(d1["deleted"], 1)

        d2 = (
            admin.post(
                f"/api/projects/{pid}/samples/delete",
                json={"keys": ["s2", "s3"]},
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(d2["deleted"], 2)

        team = admin.get("/api/team", headers=hdr).raise_for_status().json()
        self.assertEqual(team["rows"], [])

        # 7. Delete project cleanly
        admin.delete(f"/api/projects/{pid}").raise_for_status()
        self.assertEqual(admin.get("/api/team", headers=hdr).status_code, 404)


if __name__ == "__main__":
    unittest.main()
