"""Simulated cloud only. PostgreSQL is local and object operations stay in memory."""

import io
import os
import secrets
from pathlib import Path
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from backend.infrastructure.database import studio_engine
from backend.infrastructure.storage import Bucket
from scripts.data.pilot import create_admin
from tests.integration.check_postgres import local_postgres


def check():
    objects = {}
    client = Mock()
    client.put_object.side_effect = lambda **kw: objects.update({kw["Key"]: kw["Body"]})
    client.get_object.side_effect = lambda **kw: {
        "Body": io.BytesIO(objects[kw["Key"]])
    }
    origin = "https://studio.example.org"
    with (
        local_postgres() as url,
        patch.dict(
            os.environ,
            STUDIO_MODE="cloud",
            STUDIO_HOST="studio.example.org",
            STUDIO_DB="postgresql://db.example.org/studio?sslmode=require",
            R2_ACCOUNT_ID="a" * 32,
            R2_BUCKET="mock",
            R2_ACCESS_KEY_ID="mock",
            R2_SECRET_ACCESS_KEY="mock",
        ),
        patch("backend.infrastructure.storage.boto3.client", return_value=client),
    ):
        db = studio_engine(url)
        try:
            os.environ["STUDIO_PROJECT"] = Bucket().publish(
                Path("private/fixture/manifest.json")
            )
            with patch(
                "backend.infrastructure.database.studio_engine", return_value=db
            ):
                from backend import server

            def session():
                return TestClient(
                    server.app,
                    base_url=origin,
                    headers={"x-studio": "1", "origin": origin},
                )

            admin = session()
            assert not admin.get("/api/session").json()["setup"]
            assert (
                admin.get(
                    "/api/session", headers={"host": "unknown.example.org"}
                ).status_code
                == 400
            )
            password = secrets.token_urlsafe()
            with patch("scripts.data.pilot.getpass", return_value=password):
                create_admin(db)
            response = admin.post(
                "/api/login", json={"name": "admin", "password": password}
            ).raise_for_status()
            assert "secure" in response.headers["set-cookie"].lower()
            workers = []
            for name in ("one", "two", "three"):
                invite = (
                    admin.post("/api/members", json={"name": name, "role": "both"})
                    .raise_for_status()
                    .json()["code"]
                )
                worker = session()
                worker.post(
                    "/api/login",
                    json={
                        "name": name,
                        "invite": invite,
                        "password": secrets.token_urlsafe(),
                    },
                ).raise_for_status()
                workers.append(worker)
            key = next(iter(server.items))
            admin.post(
                "/api/assign", json={"keys": {key: 0}, "a": "one", "b": "two"}
            ).raise_for_status()
            path = "/api/image/" + key + "/before"
            reads = client.get_object.call_count
            assert session().get(path).status_code == 401
            assert workers[1].get(path).status_code == 403
            assert workers[2].get(path).status_code == 403
            assert client.get_object.call_count == reads
            assert (
                workers[0].get(path).raise_for_status().headers["cache-control"]
                == "no-store"
            )
            assert client.get_object.call_count == reads + 1
            print("Cloud simulation passed")
        finally:
            db.dispose()


if __name__ == "__main__":
    check()
