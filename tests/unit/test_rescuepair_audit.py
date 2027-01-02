"""Unit tests for Web RescuePair Audit template (SPEC-04):
- is_rescuepair flag separated from is_legacy
- ontology v2.1, guideline_version "2.1", single-step & empty-instruction support
- ZIP upload with metadata.json + upload limits >= 600 files / 256 MB
- annotra_export {pairs: [...]} proposal import (bbox_xyxy, class_name, confidence)
- RescuePair JSON v2.1 export & after-only / no-ignore YOLO ZIP & Split exports
"""

import io
import json
import unittest
import zipfile

from PIL import Image

from backend.services.projects import MAX_UPLOAD_FILES, MAX_ZIP_BYTES
import test_studio

a = test_studio.a
b = test_studio.b
admin = test_studio.admin


def make_png(color, size=(200, 120)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def make_pair_zip(pairs_spec, metadata_obj=None):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for stem, c_before, c_after in pairs_spec:
            zf.writestr(f"before/{stem}.png", make_png(c_before))
            zf.writestr(f"after/{stem}.png", make_png(c_after))
        if metadata_obj is not None:
            zf.writestr(
                "metadata.json",
                json.dumps(metadata_obj, ensure_ascii=False).encode("utf-8"),
            )
    return buf.getvalue()


class RescuePairAuditTests(unittest.TestCase):
    def test_upload_limits_support_250_pair_batches(self):
        self.assertGreaterEqual(MAX_UPLOAD_FILES, 600)
        self.assertGreaterEqual(MAX_ZIP_BYTES, 256 * 1024 * 1024)

    def test_full_web_rescuepair_audit_flow_and_exports(self):
        proj = (
            admin.post(
                "/api/projects",
                json={
                    "name": "RescuePair Batch 01",
                    "template": "rescuepair_audit",
                    "workflow": "two_step",
                },
            )
            .raise_for_status()
            .json()
        )
        pid = proj["id"]
        self.addCleanup(
            lambda: admin.delete(f"/api/projects/{pid}?permanent=true")
        )
        self.assertFalse(proj["is_legacy"])
        self.assertTrue(proj["is_rescuepair"])
        hdr = {"X-Project": pid}

        # 1. Upload paired ZIP with metadata.json (P0001 has instruction, P0002 has empty instruction)
        zip_bytes = make_pair_zip(
            [
                ("P0001", (20, 40, 80), (40, 120, 180)),
                ("P0002", (50, 50, 50), (140, 90, 60)),
            ],
            metadata_obj={
                "P0001": {
                    "instruction": "Add a rescue boat on the flooded road.",
                    "target_class": "rescue_boat",
                    "disaster": "flood",
                    "viewpoint": "aerial",
                    "filter_passed": True,
                },
                "P0002": {
                    "instruction": "",
                    "disaster": "wildfire",
                },
            },
        )
        up = (
            admin.post(
                f"/api/projects/{pid}/upload",
                files=[("files", ("batch01.zip", zip_bytes, "application/zip"))],
            )
            .raise_for_status()
            .json()
        )
        self.assertEqual(up["added"], 2)
        self.assertEqual(set(up["keys"]), {"P0001", "P0002"})
        self.assertEqual(up["skipped"], [])

        # 2. Import HPC annotra_export proposals format ({pairs: [{pair_id, before_objects, after_objects}]})
        annotra_export = {
            "pairs": [
                {
                    "pair_id": "P0001",
                    "before_objects": [
                        {
                            "class_name": "rescue_personnel",
                            "bbox_xyxy": [10, 15, 50, 75],
                            "confidence": 0.88,
                        }
                    ],
                    "after_objects": [
                        {
                            "class_name": "rescue_personnel",
                            "bbox_xyxy": [12, 16, 52, 76],
                            "confidence": 0.91,
                        },
                        {
                            "class_name": "rescue_boat",
                            "bbox_xyxy": [80, 30, 170, 100],
                            "confidence": 0.94,
                        },
                    ],
                }
            ]
        }
        imp = (
            admin.post(f"/api/projects/{pid}/predictions", json=annotra_export)
            .raise_for_status()
            .json()
        )
        self.assertEqual(imp["updated_samples"], 1)
        self.assertEqual(imp["total_boxes"], 3)

        # Assign both pairs to alice (step1) and bob (step2)
        admin.post(
            "/api/assign",
            headers=hdr,
            json={"keys": {"P0001": 0, "P0002": 0}, "a": "alice", "b": "bob"},
        ).raise_for_status()

        # 3. Verify Task payload for web rescuepair_audit project
        t1 = a.get("/api/task/P0001", headers=hdr).raise_for_status().json()
        self.assertFalse(t1["is_legacy"])
        self.assertTrue(t1["is_rescuepair"])
        self.assertTrue(t1["has_instruction"])
        self.assertEqual(t1["ontology"], "v2.1")
        self.assertEqual(
            t1["classes"],
            [
                "rescue_personnel",
                "rescue_boat",
                "helicopter",
                "ambulance",
                "emergency_vehicle",
            ],
        )
        self.assertEqual(len(t1["proposals"]), 3)
        self.assertIsNone(t1["instruction"])  # blind before reveal

        # Reveal instruction via endpoint
        instr = a.get("/api/instruction/P0001", headers=hdr).raise_for_status().json()
        self.assertEqual(instr, "Add a rescue boat on the flooded road.")

        # Missing SPEC-04 fields must be rejected with 422
        bad = a.put(
            "/api/task/P0001?rev=0&submit=true",
            headers=hdr,
            json=t1["data"],
        )
        self.assertEqual(bad.status_code, 422)

        # Build complete SPEC-04 draft with before object, matched after object, new after object, and ignore regions
        boxes = list(t1["data"]["boxes"])
        b_before = next(x for x in boxes if x["side"] == "before")
        a_pers = next(
            x for x in boxes if x["side"] == "after" and x["cls"] == "rescue_personnel"
        )
        a_boat = next(
            x for x in boxes if x["side"] == "after" and x["cls"] == "rescue_boat"
        )

        b_before.update(decision="accepted", valid="true", occ="none")
        a_pers.update(
            decision="accepted",
            valid="true",
            new="false",
            match=b_before["id"],
            occ="partial",
        )
        a_boat.update(
            decision="accepted",
            valid="true",
            new="true",
            match="",
            occ="none",
        )
        # Add 1 before ignore region & 1 after ignore region (valid="ambiguous")
        boxes.append(
            {
                "id": "before-ign-1",
                "side": "before",
                "cls": "emergency_vehicle",
                "xy": [140, 10, 185, 45],
                "source": None,
                "decision": "manual",
                "valid": "ambiguous",
                "occ": "heavy",
                "notes": "blurry edge on before",
            }
        )
        boxes.append(
            {
                "id": "after-ign-1",
                "side": "after",
                "cls": "helicopter",
                "xy": [5, 85, 45, 115],
                "source": None,
                "decision": "manual",
                "valid": "ambiguous",
                "new": "ambiguous",
                "match": "",
                "occ": "heavy",
                "notes": "unclear distant silhouette",
            }
        )

        draft1 = dict(
            t1["data"],
            boxes=boxes,
            scanned=True,
            revealed=False,  # should fail while has_instruction is True
            status="valid",
            notes="clean flood edit",
            seconds=45,
        )
        unrevealed = a.put(
            "/api/task/P0001?rev=0&submit=true", headers=hdr, json=draft1
        )
        self.assertEqual(unrevealed.status_code, 422)

        draft1["revealed"] = True
        a.put(
            "/api/task/P0001?rev=0&submit=true", headers=hdr, json=draft1
        ).raise_for_status()

        # 4. Step 2 review by bob
        t1_b = b.get("/api/task/P0001", headers=hdr).raise_for_status().json()
        self.assertEqual(t1_b["step"], "reviewed")
        # Step 2 without reason must fail 422
        no_reason = b.put(
            f"/api/task/P0001?rev={t1_b['rev']}&submit=true",
            headers=hdr,
            json=dict(t1_b["data"], reason=""),
        )
        self.assertEqual(no_reason.status_code, 422)

        draft2 = dict(
            t1_b["data"],
            scanned=True,
            revealed=True,
            reason="Verified match_before and ignore regions",
            seconds=30,
        )
        b.put(
            f"/api/task/P0001?rev={t1_b['rev']}&submit=true",
            headers=hdr,
            json=draft2,
        ).raise_for_status()

        # 5. Pair with empty instruction (P0002): submitting WITHOUT revealed=True must succeed
        t2 = a.get("/api/task/P0002", headers=hdr).raise_for_status().json()
        self.assertFalse(t2["has_instruction"])
        draft_p2 = dict(
            t2["data"],
            boxes=[],
            scanned=True,
            revealed=False,
            status="missing_requested_object",
            notes="no rescue objects",
            seconds=20,
        )
        a.put(
            "/api/task/P0002?rev=0&submit=true", headers=hdr, json=draft_p2
        ).raise_for_status()

        # 6. Export RescuePair JSON v2.1
        rp_resp = admin.get(f"/api/projects/{pid}/export?format=rescuepair")
        rp_resp.raise_for_status()
        rp = rp_resp.json()
        self.assertEqual(rp["guideline_version"], "2.1")
        self.assertEqual(rp["ontology"], "v2.1")
        by_id = {r["pair_id"]: r for r in rp["records"]}
        self.assertIn("P0001", by_id)
        r1 = by_id["P0001"]
        self.assertEqual(r1["annotation"]["guideline_version"], "2.1")
        self.assertEqual(r1["annotation"]["step"], "reviewed")
        self.assertEqual(r1["annotation"]["annotators"], ["alice", "bob"])
        self.assertEqual(r1["annotation"]["proposals_shown"], "pair")
        self.assertAlmostEqual(r1["annotation"]["minutes_spent"], 1.25, places=2)
        self.assertEqual(r1["generation_status"], "valid")
        self.assertEqual(len(r1["before_objects"]), 1)
        self.assertEqual(len(r1["after_objects"]), 2)
        self.assertEqual(len(r1["before_ignore_regions"]), 1)
        self.assertEqual(len(r1["ignore_regions"]), 1)
        matched = next(o for o in r1["after_objects"] if o["is_newly_added"] == "false")
        self.assertEqual(matched["match_before"], b_before["id"])
        self.assertEqual(r1["metadata"]["instruction"], "Add a rescue boat on the flooded road.")
        self.assertEqual(r1["metadata"]["target_class"], "rescue_boat")

        # 7. Export YOLO ZIP: ONLY after labels, ZERO before labels, ZERO ignore regions!
        yolo_resp = admin.get(f"/api/projects/{pid}/export?format=yolo")
        yolo_resp.raise_for_status()
        with zipfile.ZipFile(io.BytesIO(yolo_resp.content)) as zf:
            names = zf.namelist()
            self.assertIn("labels/P0001_after.txt", names)
            self.assertFalse(any("_before.txt" in n for n in names))
            lines = [
                ln.strip()
                for ln in zf.read("labels/P0001_after.txt").decode().splitlines()
                if ln.strip()
            ]
            # Exactly 2 positive after boxes (rescue_personnel + rescue_boat), NO ignore region!
            self.assertEqual(len(lines), 2)
            cids = {int(ln.split()[0]) for ln in lines}
            self.assertEqual(cids, {0, 1})  # 0=rescue_personnel, 1=rescue_boat (NOT 2=helicopter ignore)

        # 8. Export Split YOLO ZIP also preserves after-only & excludes ignore regions
        split_resp = admin.get(
            f"/api/projects/{pid}/export-split?format=yolo&train=1.0&val=0.0&test=0.0"
        )
        split_resp.raise_for_status()
        with zipfile.ZipFile(io.BytesIO(split_resp.content)) as zf:
            names = zf.namelist()
            self.assertFalse(any("_before.txt" in n for n in names))
            after_label = next(n for n in names if n.endswith("P0001_after.txt"))
            lines = [ln.strip() for ln in zf.read(after_label).decode().splitlines() if ln.strip()]
            self.assertEqual(len(lines), 2)

    def test_single_step_rescuepair_and_zip_embedded_proposals(self):
        proj = (
            admin.post(
                "/api/projects",
                json={
                    "name": "RescuePair Single Step",
                    "template": "rescuepair_audit",
                    "workflow": "single",
                },
            )
            .raise_for_status()
            .json()
        )
        pid = proj["id"]
        self.addCleanup(
            lambda: admin.delete(f"/api/projects/{pid}?permanent=true")
        )
        hdr = {"X-Project": pid}

        zip_bytes = make_pair_zip(
            [("S001", (10, 20, 30), (90, 110, 130))],
            metadata_obj={
                "S001": {
                    "instruction": "Insert ambulance near bridge.",
                    "before_objects": [],
                    "after_objects": [
                        {
                            "class_name": "ambulance",
                            "bbox_xyxy": [40, 20, 120, 90],
                            "confidence": 0.86,
                        }
                    ],
                }
            },
        )
        admin.post(
            f"/api/projects/{pid}/upload",
            files=[("files", ("single.zip", zip_bytes, "application/zip"))],
        ).raise_for_status()
        admin.post(
            "/api/assign",
            headers=hdr,
            json={"keys": {"S001": 0}, "a": "alice", "b": ""},
        ).raise_for_status()

        task = a.get("/api/task/S001", headers=hdr).raise_for_status().json()
        self.assertEqual(len(task["proposals"]), 1)
        self.assertEqual(task["proposals"][0]["cls"], "ambulance")
        box = dict(
            task["data"]["boxes"][0],
            decision="accepted",
            valid="true",
            new="true",
            occ="none",
        )
        draft = dict(
            task["data"],
            boxes=[box],
            scanned=True,
            revealed=True,
            status="valid",
            seconds=15,
        )
        a.put("/api/task/S001?rev=0&submit=true", headers=hdr, json=draft).raise_for_status()

        release = admin.get("/api/release", headers=hdr).raise_for_status().json()
        self.assertEqual(len(release["records"]), 1)
        lbl = release["records"][0]["label"]
        self.assertEqual(lbl["annotation"]["guideline_version"], "2.1")
        self.assertEqual(lbl["annotation"]["step"], "step1")
        self.assertEqual(len(lbl["after_objects"]), 1)
        self.assertEqual(lbl["after_objects"][0]["class_name"], "ambulance")


if __name__ == "__main__":
    unittest.main()
