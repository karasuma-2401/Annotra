import io
import os
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from fastapi import HTTPException

from backend.infrastructure.storage import Bucket, cloud_config


class StorageTests(unittest.TestCase):
    def test_roundtrip(self):
        data = {}
        bucket = Bucket.__new__(Bucket)
        bucket.name = "fake"
        bucket.client = Mock()
        bucket.client.put_object.side_effect = lambda **kw: data.update(
            {kw["Key"]: kw["Body"]}
        )
        bucket.client.get_object.side_effect = lambda **kw: {
            "Body": io.BytesIO(data[kw["Key"]])
        }
        sha = bucket.publish(Path("private/fixture/manifest.json"))
        project, items = bucket.project(sha)
        self.assertEqual(sha, project)
        self.assertEqual(bucket.client.get_object.call_count, 1)
        self.assertEqual(len(items), 12)
        info = next(iter(items.values()))["images"]["before"]
        self.assertEqual(
            bucket.image(info["sha256"]),
            (Path("private/fixture") / info["file"]).read_bytes(),
        )
        data["images/" + info["sha256"]] = b"invalid"
        with self.assertRaises(HTTPException) as error:
            bucket.image(info["sha256"])
        self.assertEqual(error.exception.status_code, 502)
        bucket.client.get_object.side_effect = TimeoutError()
        with self.assertRaises(HTTPException) as error:
            bucket.project(sha)
        self.assertEqual(error.exception.status_code, 503)

    def test_image_cache_hit_and_eviction(self):
        from collections import OrderedDict
        import threading

        payloads = {
            "a": b"\x89PNG" + b"a" * 60,
            "b": b"\x89PNG" + b"b" * 60,
            "c": b"\x89PNG" + b"c" * 60,
        }
        from backend.domain.model import digest

        shas = {k: digest(v) for k, v in payloads.items()}
        objects = {"images/" + shas[k]: v for k, v in payloads.items()}
        bucket = Bucket.__new__(Bucket)
        bucket.name = "fake"
        bucket._image_cache = OrderedDict()
        bucket._cache_bytes = 0
        bucket._cache_limit = 140  # fits 2 entries (64 bytes each), evicts oldest on 3rd
        bucket._cache_lock = threading.Lock()
        bucket.client = Mock()
        bucket.client.get_object.side_effect = lambda **kw: {
            "Body": io.BytesIO(objects[kw["Key"]])
        }

        self.assertEqual(bucket.image(shas["a"]), payloads["a"])
        self.assertEqual(bucket.image(shas["a"]), payloads["a"])
        self.assertEqual(bucket.client.get_object.call_count, 1)

        self.assertEqual(bucket.image(shas["b"]), payloads["b"])
        self.assertEqual(bucket.client.get_object.call_count, 2)
        # Touch "a" so "b" becomes LRU
        self.assertEqual(bucket.image(shas["a"]), payloads["a"])
        self.assertEqual(bucket.client.get_object.call_count, 2)
        # Loading "c" evicts "b", keeps "a"
        self.assertEqual(bucket.image(shas["c"]), payloads["c"])
        self.assertEqual(bucket.client.get_object.call_count, 3)
        self.assertEqual(bucket.image(shas["a"]), payloads["a"])
        self.assertEqual(bucket.client.get_object.call_count, 3)
        self.assertEqual(bucket.image(shas["b"]), payloads["b"])
        self.assertEqual(bucket.client.get_object.call_count, 4)

    @patch.dict(
        os.environ,
        STUDIO_MODE="cloud",
        STUDIO_HOST="studio.example.org",
        STUDIO_PROJECT="a" * 64,
        STUDIO_DB="postgresql://db.example.org/pilot?sslmode=require",
    )
    def test_cloud(self):
        self.assertEqual(cloud_config(), "studio.example.org")
        for key, value in [
            ("STUDIO_DB", "sqlite:///test"),
            ("STUDIO_DB", "postgresql://db.example.org/pilot"),
            ("STUDIO_HOST", "*"),
            ("STUDIO_PROJECT", "../bad"),
        ]:
            with patch.dict(os.environ, {key: value}), self.assertRaises(ValueError):
                cloud_config()

    @patch.dict(os.environ, STUDIO_FRONTEND_ORIGIN="https://studio-test.vercel.app")
    def test_https_and_origin(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from sqlalchemy import MetaData, Table, create_engine
        from sqlalchemy.pool import StaticPool

        from backend.api.team import register

        app = FastAPI()
        db = create_engine(
            "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
        )
        register(
            app, db, "pilot", {}, Table("revision", MetaData()), "studio.example.org"
        )
        with TestClient(app, base_url="http://studio.example.org") as client:
            self.assertEqual(client.get("/api/session").status_code, 403)
        with TestClient(
            app, base_url="https://studio.example.org", headers={"x-studio": "1"}
        ) as client:
            self.assertEqual(client.get("/api/session").status_code, 200)
            self.assertFalse(client.get("/api/session").json()["setup"])
            for origin in [
                "https://other.example.org",
                "null",
                "https://studio-test-preview.vercel.app",
                "https://studio-test.vercel.app.example.org",
            ]:
                self.assertEqual(
                    client.post("/api/login", headers={"origin": origin}).status_code,
                    403,
                )
            self.assertEqual(
                client.post(
                    "/api/login", headers={"origin": "https://studio.example.org"}
                ).status_code,
                422,
            )
            self.assertEqual(
                client.post(
                    "/api/login", headers={"origin": "https://studio-test.vercel.app"}
                ).status_code,
                422,
            )
        db.dispose()
