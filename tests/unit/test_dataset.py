import json
import tempfile
import unittest
from pathlib import Path

from scripts.data.dataset import stage


class ImportTests(unittest.TestCase):
    def test_staging(self):
        src = Path("private/fixture/manifest.json")
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            first = stage(src, "Pilot", root)
            self.assertEqual(first, stage(src, "Pilot", root))
            self.assertEqual(first["unique_images"], 24)
            version = root / first["version"] / "manifest.json"
            raw = json.loads(version.read_bytes())
            duplicate = dict(raw[0], id="dup")
            for extra in [
                duplicate,
                dict(duplicate, split="test"),
                dict(duplicate, id=raw[0]["id"]),
            ]:
                invalid = version.with_name("invalid.json")
                invalid.write_text(json.dumps([raw[0], extra]))
                with self.assertRaises(ValueError):
                    stage(invalid, "Test", root)
            image = version.parent / raw[0]["images"]["before"]["file"]
            image.write_bytes(b"tampered")
            with self.assertRaises(ValueError):
                stage(src, "Pilot", root)
