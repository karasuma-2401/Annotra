"""Exercise Studio with a new isolated local PostgreSQL cluster on Windows."""

import os
import secrets
import socket
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path

import sqlalchemy as sa
from fastapi.testclient import TestClient

from backend.api.team import accounts, ph


@contextmanager
def local_postgres():
    tools = Path("C:/Program Files/PostgreSQL/18/bin")
    password = secrets.token_urlsafe(36)
    with tempfile.TemporaryDirectory(dir="private", prefix="pg-check-") as folder:
        data = Path(folder).resolve() / "data"
        pwdfile = data.parent / "init-pw"
        pwdfile.write_text(password + "\n", encoding="ascii")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        subprocess.run(
            [
                tools / "initdb.exe",
                "-D",
                data,
                "-U",
                "studio_check",
                f"--pwfile={pwdfile}",
                "-A",
                "scram-sha-256",
                "--no-locale",
                "-E",
                "UTF8",
            ],
            input=password + "\n",
            text=True,
            check=True,
            stdout=subprocess.DEVNULL,
        )
        pwdfile.unlink()
        ctl = [tools / "pg_ctl.exe", "-D", data, "-w"]
        subprocess.run(
            [
                *ctl,
                "-l",
                str(data.parent / "check.log"),
                "-o",
                f"-h 127.0.0.1 -p {port}",
                "start",
            ],
            check=True,
        )
        try:
            yield sa.URL.create(
                "postgresql+psycopg",
                username="studio_check",
                password=password,
                host="127.0.0.1",
                port=port,
                database="postgres",
            )
        finally:
            subprocess.run([*ctl, "stop", "-m", "fast"], check=True)


def run():
    with local_postgres() as url:
        os.environ["STUDIO_MODE"] = "local"
        os.environ["STUDIO_DB"] = url.render_as_string(hide_password=False)
        os.environ["STUDIO_MANIFEST"] = "private/fixture/manifest.json"
        from backend import server

        try:
            admin_pw = secrets.token_urlsafe()
            with server.db.begin() as conn:
                conn.execute(
                    accounts.insert().values(
                        name="admin",
                        role="admin",
                        password=ph.hash(admin_pw),
                        active=True,
                    )
                )

            def login(name, password, invite=None):
                client = TestClient(server.app, headers={"X-Studio": "1"})
                client.post(
                    "/api/login",
                    json={"name": name, "password": password, "invite": invite},
                ).raise_for_status()
                return client

            admin = login("admin", admin_pw)
            workers = []
            for name in ("worker1", "worker2"):
                code = (
                    admin.post("/api/members", json={"name": name, "role": "both"})
                    .raise_for_status()
                    .json()["code"]
                )
                workers.append(login(name, secrets.token_urlsafe(), code))
            key = next(iter(server.items))
            admin.post(
                "/api/assign", json={"keys": {key: 0}, "a": "worker1", "b": "worker2"}
            ).raise_for_status()
            assert workers[1].get("/api").json()["tasks"] == []
            task = "/api/task/" + key
            draft = workers[0].get(task).raise_for_status().json()["data"]
            draft.update(scanned=True, revealed=True, status="missing_requested_object")
            for box in draft["boxes"]:
                box["decision"] = "rejected"
            for idx, worker in enumerate(workers):
                if idx:
                    draft = worker.get(task).raise_for_status().json()["data"]
                    draft.update(scanned=True, revealed=True, reason="integration test")
                worker.put(task + "?rev=0&submit=true", json=draft).raise_for_status()
                assert (
                    worker.get("/api").raise_for_status().json()["tasks"][0]["state"]
                    == "done"
                )
            assert (
                len(
                    admin.get("/api/team")
                    .raise_for_status()
                    .json()["rows"][0]["finished"]
                )
                == 2
            )
            assert (
                workers[1]
                .get("/api/export")
                .raise_for_status()
                .json()["records"][0]["label"]["annotation"]["step"]
                == "reviewed"
            )
            feed = workers[1].get("/api/inbox").raise_for_status().json()["items"]
            assert feed[0]["key"] == key and feed[0]["action"] == "review"
            assert workers[1].get(f"/api/workflow/{key}").raise_for_status().json()[
                "actions"
            ] == ["request"]
            from concurrent.futures import ThreadPoolExecutor
            from threading import Barrier
            from time import perf_counter

            clients = []
            n = 15
            start = Barrier(n, timeout=30)
            for i in range(n):
                name = f"load{i}"
                code = (
                    admin.post("/api/members", json={"name": name, "role": "both"})
                    .raise_for_status()
                    .json()["code"]
                )
                clients.append(login(name, secrets.token_urlsafe(), code))
            for i in range(n):
                sample = f"loadcase{i}"
                server.items[sample] = dict(
                    server.items[key], id=sample, mode="independent", proposals=[]
                )
                admin.post(
                    "/api/assign",
                    json={
                        "keys": {sample: 0},
                        "a": f"load{i}",
                        "b": f"load{(i + 1) % n}",
                    },
                ).raise_for_status()

            def exercise(i):
                client = clients[i]
                endpoint = f"/api/task/loadcase{i}"
                assert client.get(f"/api/task/loadcase{(i + 2) % n}").status_code == 403
                start.wait()
                results = []
                for rev in range(4):
                    begin = perf_counter()
                    current = client.get(endpoint).raise_for_status().json()
                    assert current["rev"] == rev
                    data = current["data"]
                    data["notes"] = f"session {i} edit {rev}"
                    mid = perf_counter()
                    response = client.put(
                        endpoint + f"?rev={rev}&submit=false", json=data
                    ).raise_for_status()
                    results.append(
                        (
                            (mid - begin) * 1000,
                            (perf_counter() - mid) * 1000,
                            len(response.request.content),
                        )
                    )
                assert (
                    client.put(endpoint + "?rev=0&submit=false", json=data).status_code
                    == 409
                )
                return results

            with ThreadPoolExecutor(max_workers=n) as pool:
                samples = [
                    row for batch in pool.map(exercise, range(n)) for row in batch
                ]
            for metric, values in zip(
                ["GET ms", "PUT ms", "payload bytes"], zip(*samples)
            ):
                print(metric, "p95", round(sorted(values)[56], 1), "n", len(values))
            print("PostgreSQL integration passed")
        finally:
            server.db.dispose()


if __name__ == "__main__":
    run()
