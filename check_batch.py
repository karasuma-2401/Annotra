"""Run standalone with a temporary database and three pilot items."""

import json, os, secrets, tempfile, unittest, shutil
from pathlib import Path
from fastapi.testclient import TestClient
from dataset import stage, verify_release


def login(name):
    client = TestClient(server.app, headers={"X-Studio": "1"})
    body = dict(name=name, password=secrets.token_urlsafe())
    if name != "admin":
        body["invite"] = admin.post(
            "/api/members", json={"name": name, "role": "both"}
        ).json()["code"]
    assert client.post("/api/login", json=body).is_success
    return client


def get(k, u):
    return u.get("/api/task/" + k)


def put(k, u, data, rev, submit):
    return u.put("/api/task/" + k, json=data, params=dict(rev=rev, submit=submit))


def setUpModule():
    global server, admin, a, b, source
    tmp = tempfile.TemporaryDirectory()
    unittest.addModuleCleanup(tmp.cleanup)
    root = Path(tmp.name)
    fixture = Path("private/fixture")
    rows = json.loads((fixture / "manifest.json").read_bytes())[:3]
    for item in rows:
        item["split"] = "pilot"
        for side, info in item["images"].items():
            src = fixture / info["file"]
            info["file"] = item["id"] + side + src.suffix
            shutil.copy(src, root / info["file"])
    src = root / "manifest.json"
    src.write_text(json.dumps(rows))
    trial = stage(src, "Calibration", root / "versions", calibration=True)
    assert trial["modes"] == {"independent": 3}
    batch = stage(src, "Sample", root / "versions")
    source = root / "versions" / batch["version"] / "manifest.json"
    os.environ.update(
        STUDIO_MODE="local",
        STUDIO_DB="sqlite:///" + str(root / "test.sqlite"),
        STUDIO_MANIFEST=str(source),
    )
    import server

    unittest.addModuleCleanup(server.db.dispose)
    admin = login("admin")
    a, b = login("alice"), login("bob")


class Batch(unittest.TestCase):
    def test_pilot(self):

        template = next(i for i in server.items.values() if i["mode"] == "independent")
        manifest = [template]
        assert admin.post("/api/preflight", json=manifest).json()["count"] == 1
        assert (
            admin.post(
                "/api/preflight", json=[dict(template, split="test")]
            ).status_code
            == 422
        )
        assert admin.post("/api/preflight", json=manifest * 2).status_code == 422
        assert (
            admin.post("/api/preflight", json=json.loads(source.read_bytes())).json()[
                "boxes"
            ]
            > 0
        )
        assert a.get("/api/plan").status_code == 403
        plan = admin.get("/api/plan").json()
        assert len(plan["rows"]) == 3
        from concurrent.futures import ThreadPoolExecutor

        def allocate(_):
            return admin.post("/api/plan", json=plan).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(allocate, [1, 2])) == [200, 409]
        assert admin.post("/api/plan", json=plan).status_code == 409
        who = {"alice": a, "bob": b}
        for row in plan["rows"]:
            k = row["id"]
            one, two = who[row["a"]], who[row["b"]]
            assert one != two
            d = get(k, one).json()["data"]
            d.update(scanned=True, revealed=True, status="ambiguous", notes="pilot")
            for box in d["boxes"]:
                box.update(
                    decision="accepted", new="ambiguous", valid="true", occ="none"
                )
            assert put(k, one, d, 0, True).is_success
            url = "/api/decisions/" + k
            decision = dict(choice="right", reason="pilot review")
            assert admin.post(url, json=decision).status_code == 409
            assert k not in admin.get("/api/decisions").text
            d = get(k, two).json()["data"]
            d.update(
                scanned=True,
                revealed=True,
                status="ambiguous",
                reason="review",
                notes="review",
            )
            result = put(k, two, d, 0, True)
            assert result.is_success, result.text
            assert a.get("/api/decisions").status_code == 403
            assert admin.get("/api/locked").status_code == 409
            assert admin.post(url, json=decision).is_success
            assert admin.post(url, json=decision).status_code == 409
        bundle = admin.get("/api/locked").json()
        assert len(bundle["records"]) == 6 and len(bundle["selected"]) == 3
        assert all(
            r["record"]["draft"]["notes"] == "review" for r in bundle["selected"]
        )
        assert verify_release(bundle, source)["complete"] == 3
        bundle["selected"][0]["decision"]["choice"] = "left"
        with self.assertRaises(ValueError):
            verify_release(bundle, source)
        assert b.get("/api/locked").status_code == 403
        for i in range(4):
            login("pilot" + str(i)).close()
        for i in range(24):
            server.items["load-" + str(i)] = dict(template, id="load-" + str(i))
        from collections import Counter

        rows = admin.get("/api/plan").json()["rows"]
        assert len(rows) == 24 and all(r["a"] != r["b"] for r in rows)
        counts = Counter(r[k] for r in rows + plan["rows"] for k in ("a", "b"))
        assert len(counts) == 6 and max(counts.values()) - min(counts.values()) <= 2


if __name__ == "__main__":
    unittest.main()
