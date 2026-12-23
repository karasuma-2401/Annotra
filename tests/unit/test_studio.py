import os
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

tmp = tempfile.TemporaryDirectory()
os.environ.update(
    STUDIO_MODE="local",
    STUDIO_DB="sqlite:///" + str(Path(tmp.name) / "test.db"),
    STUDIO_MANIFEST="private/fixture/manifest.json",
)
import concurrent.futures
import secrets

from backend import server


def fresh():
    return TestClient(server.app, headers={"X-Studio": "1"})


admin = fresh()
assert admin.post(
    "/api/login", json={"name": "admin", "password": secrets.token_urlsafe()}
).is_success


def create(name, role="both"):
    invite = admin.post("/api/members", json={"name": name, "role": role}).json()
    client = fresh()
    login = {
        "name": name,
        "password": secrets.token_urlsafe(),
        "invite": invite["code"],
    }
    assert client.post("/api/login", json=login).is_success
    assert fresh().post("/api/login", json=login).status_code == 401
    return client


a, b = create("alice"), create("bob")


def assign(key, first="alice", second="bob", version=0):
    return admin.post(
        "/api/assign", json={"keys": {key: version}, "a": first, "b": second}
    )


for key, item in server.items.items():
    assert (
        assign(key) if item["first"] == "A1" else assign(key, "bob", "alice")
    ).is_success


def put(k, u, data, rev=0, final=False):
    return u.put("/api/task/" + k, json=data, params={"rev": rev, "submit": final})


def get(k, u):
    return u.get("/api/task/" + k)


class Studio(unittest.TestCase):
    def setUp(self):
        initial = set(server.items)

        def cleanup():
            keys = set(server.items) - initial
            if not keys:
                return
            with server.db.begin() as conn:
                for table in (server.events, server.jobs):
                    conn.execute(
                        table.delete().where(
                            table.c.key.in_(keys), table.c.project == server.project
                        )
                    )
            for key in keys:
                server.items.pop(key)

        self.addCleanup(cleanup)

    def test_transfer(self):
        replacement = create("replacement")
        original = create("outgoing")
        create("reviewonly", "reviewer")
        for mode in ("assisted", "independent"):
            key = "handover-" + mode
            server.items[key] = dict(
                next(i for i in server.items.values() if i["mode"] == mode), id=key
            )
            assert assign(key, "outgoing", "bob").is_success
            d = get(key, original).json()["data"]
            d.update(notes="first notes", seconds=90, scanned=True)
            assert put(key, original, d).is_success
            url = "/api/transfer/" + key
            payload = {
                "from": "outgoing",
                "to": "replacement",
                "reason": "shift change",
                "version": 1,
            }
            assert a.post(url, json=payload).status_code == 403
            for invalid in [dict(to="reviewonly"), dict(to="bob"), dict(reason=" ")]:
                assert admin.post(url, json=payload | invalid).status_code == 422
            if mode == "independent":
                assert admin.post("/api/members/outgoing/toggle").is_success
            assert admin.post(url, json=payload).is_success
            assert admin.post(url, json=payload).status_code == 409
            assert get(key, original).status_code in (401, 403)
            row = get(key, replacement).json()
            assert not row["data"]["scanned"] and row["data"]["seconds"] == 0
            assert row["data"]["notes"] == ("first notes" if mode == "assisted" else "")
            assert row["rev"] == int(mode == "assisted")
            with server.db.connect() as conn:
                assert (
                    conn.scalar(
                        server.sa.select(server.events.c.data).where(
                            server.events.c.key == key,
                            server.events.c.actor == "outgoing",
                        )
                    )["notes"]
                    == "first notes"
                )

    def test_transfer_reviewer_preserves_submitted_step(self):
        key = "transfer-review"
        server.items[key] = dict(
            next(i for i in server.items.values() if i["mode"] == "blank"), id=key
        )
        reviewer = create("shift2", "reviewer")
        assert assign(key).is_success
        draft = get(key, a).json()["data"]
        draft.update(scanned=True, revealed=True, status="ambiguous")
        assert put(key, a, draft, 0, True).is_success
        replacement = {
            "version": 1,
            "from": "alice",
            "to": "shift2",
            "reason": "shift change",
        }
        url = "/api/transfer/" + key
        assert admin.post(url, json=replacement).status_code in (409, 422)
        replacement["from"] = "bob"
        assert admin.post(url, json=replacement).is_success
        assert get(key, b).status_code == 403
        data = get(key, reviewer).json()["data"]
        data.update(scanned=True, revealed=True, status="valid", reason="checked")
        assert put(key, reviewer, data, 0, True).is_success
        assert get(key, a).json()["data"]["status"] == "ambiguous"
        replacement.update(version=2, to="bob")
        replacement["from"] = "shift2"
        assert admin.post(url, json=replacement).status_code == 409

    def test_team(self):
        k = next(iter(server.items))
        assert fresh().get("/api", headers={"X-Actor": "A1"}).status_code == 401
        assert a.get("/api/team").status_code == 403
        assert assign(k, "alice", "alice").status_code == 422
        assert assign(k, "alice", "bob").status_code == 409
        reviewer = create("reviewer", "reviewer")
        assert assign(k, "reviewer", "alice", 1).status_code == 422
        assert reviewer.get("/api/image/" + k + "/after").status_code == 403
        assert admin.post("/api/members/reviewer/toggle").is_success
        assert reviewer.get("/api").status_code == 401
        assert admin.get("/api/team").is_success

    def test_concurrent(self):
        people = [create("pilot" + str(i)) for i in range(15)]
        for i in range(15):
            key = "sample" + str(i)
            server.items[key] = dict(
                next(iter(server.items.values())),
                id=key,
                mode="independent",
                proposals=[],
            )
            assert assign(key, "pilot" + str(i), "pilot" + str((i + 1) % 15)).is_success

        def flow(i):
            key = "sample" + str(i)
            who = people[i]
            assert len(who.get("/api").json()["tasks"]) == 2
            d = get(key, who).json()["data"]
            assert put(key, who, d).is_success

        with concurrent.futures.ThreadPoolExecutor(max_workers=15) as pool:
            list(pool.map(flow, range(15)))
        assert assign("sample0", version=1).status_code == 409

    def test_batch_atomicity(self):
        names = ["batch-first", "batch-second"]
        for key in names:
            server.items[key] = dict(next(iter(server.items.values())), id=key)
            assert assign(key).is_success
        result = admin.post(
            "/api/assign",
            json={"keys": {names[0]: 1, names[1]: 9}, "a": "bob", "b": "alice"},
        )
        assert result.status_code == 409
        assert get(names[0], a).is_success and get(names[0], b).status_code == 403
        assert assign(names[0], "bob", "alice", 1).is_success
        assert get(names[0], a).status_code == 403 and get(names[0], b).is_success

    def test_sessions(self):
        account = create("temp-user")
        assert account.get("/api").is_success
        assert (
            account.post(
                "/api/logout", headers={"Sec-Fetch-Site": "cross-site"}
            ).status_code
            == 403
        )
        assert account.post("/api/logout").is_success
        assert account.get("/api").status_code == 401

    def test_corrections(self):
        k = "correction"
        server.items[k] = dict(next(iter(server.items.values())), id=k)
        assert assign(k).is_success
        url = "/api/workflow/" + k

        def state(u):
            return u.get(url).json()

        def act(u, action, reason="check box", code=200, token=None):
            result = u.post(
                url,
                json=dict(
                    token=token or state(u)["token"], action=action, reason=reason
                ),
            )
            assert result.status_code == code, result.text

        def submit(u, notes):
            task = get(k, u).json()
            d = task["data"]
            d.update(
                scanned=True,
                revealed=True,
                status="ambiguous",
                notes=notes,
                reason="OK",
            )
            for box in d["boxes"]:
                box.update(
                    decision="accepted", new="ambiguous", valid="true", occ="none"
                )
            assert put(k, u, d, task["rev"], True).is_success

        def exported(u):
            return len(u.get("/api/export").json()["records"])

        count = exported(a)
        assert b.get(url).status_code == 403
        submit(a, "one")
        version = f"/api/versions/{k}"
        assert fresh().get(version + "?actor=alice&rev=1").status_code == 401
        assert b.get(version + "?actor=alice&rev=1").status_code == 403
        assert (
            admin.get(version + "?actor=alice&rev=1").json()["boxes"]
            == a.get(version + "?actor=alice&rev=1").json()["boxes"]
        )
        assert (
            admin.get(version + "/image/before").content
            == a.get("/api/image/" + k + "/before").content
        )
        assert b.get("/api/inbox").json()["items"][0]["action"] == "review"
        assert all(i["key"] != k for i in a.get("/api/inbox").json()["items"])
        act(a, "reopen1", code=403)
        act(a, "recall", "")
        assert exported(a) == count
        assert get(k, b).status_code == 403
        submit(a, "two")
        stale = state(a)["token"]
        old = get(k, b).json()
        act(a, "recall", code=409, token=stale)
        act(a, "request")
        assert next(r for r in admin.get("/api/team").json()["rows"] if r["id"] == k)[
            "requested"
        ]
        assert admin.get("/api/inbox").json()["items"][0]["action"] == "request"
        act(admin, "deny")
        act(b, "return", " ", 422)
        act(b, "return")
        assert a.get("/api/inbox").json()["items"][0]["reason"] == "check box"
        assert next(t for t in a.get("/api").json()["tasks"] if t["id"] == k)[
            "returned"
        ]
        assert b.get(version + "/image/before").status_code == 403
        assert "check box" in get(k, a).json()["notice"]
        assert get(k, b).status_code == 403
        submit(a, "three")
        assert get(k, b).json()["data"]["notes"] == "three"
        assert put(k, b, old["data"], old["rev"]).status_code == 409
        submit(b, "review")
        act(b, "request")
        act(admin, "reopen2")
        assert not get(k, b).json()["final"] and get(k, a).json()["final"]
        submit(b, "revision")
        assert admin.post(
            "/api/decisions/" + k, json=dict(choice="right", reason="done")
        ).is_success
        act(admin, "reopen1", code=403)
        act(admin, "fork1")
        assert not get(k, a).json()["final"] and get(k, b).status_code == 403
        assert exported(a) == count
        assert k not in [r["id"] for r in admin.get("/api/decisions").json()]
        submit(a, "four")
        submit(b, "last")
        assert exported(a) == count + 1
        row = next(r for r in admin.get("/api/decisions").json() if r["id"] == k)
        assert row["decision"] is None and row["right"]["notes"] == "last"
        assert len([r for r in state(admin)["history"] if r["action"] == "submit"]) == 7
        assert (
            admin.post(
                "/api/decisions/" + k,
                json=dict(choice="right", reason="done", parents=[1, 1]),
            ).status_code
            == 409
        )
        act(admin, "reopen1")
        assert not get(k, a).json()["final"]

    def test_review(self):
        k = next(iter(server.items))
        assert get(k, b).status_code == 403
        d = get(k, a).json()["data"]
        d.update(scanned=True, revealed=True, status="ambiguous")
        assert put(k, a, d, 0, True).status_code == 422
        for box in d["boxes"]:
            box.update(decision="accepted", new="ambiguous", valid="true", occ="none")
        assert put(k, a, d).status_code == 200
        assert put(k, a, d).status_code == 409
        assert put(k, a, d, 1, True).status_code == 200
        assert put(k, a, d, 2).status_code == 409
        review = get(k, b).json()
        assert not review["data"]["scanned"]
        d["reason"] = "OK"
        assert put(k, b, d, 0, True).status_code == 200
        out = b.get("/api/export").json()["records"][0]["label"]
        assert out["annotation"]["annotators"] == ["alice", "bob"]
        assert out["after_objects"] and not out["ignore_regions"]
        assert len(a.get("/api/history/" + k).json()) == 2
        assert len(b.get("/api/history/" + k).json()) == 1
        from scripts.data.dataset import verify_release

        result = admin.get("/api/release").json()
        assert verify_release(result, server.manifest)["complete"] >= 1
        result["records"][0]["revision"] += 1
        with self.assertRaises(ValueError):
            verify_release(result, server.manifest)

    def test_private(self):
        k = next(k for k, i in server.items.items() if i["mode"] == "independent")
        assert a.get("/api/task/" + k, headers={"X-Member": "bob"}).status_code == 403
        d = get(k, a).json()["data"]
        d.update(
            notes="private",
            scanned=True,
            status="missing_requested_object",
            revealed=True,
        )
        assert put(k, a, d, 0, True).status_code == 200
        other = get(k, b).json()
        assert (
            not other["data"]["notes"] and not other["proposals"] and not other["final"]
        )
        assert "private" not in b.get("/api/export").text

    def test_invalid_link(self):
        k = list(server.items)[1]
        d = get(k, b).json()["data"]
        d.update(scanned=True, revealed=True, status="valid")
        for box in d["boxes"]:
            box.update(decision="accepted", new="false", valid="true", occ="none")
        assert put(k, b, d, 0, True).status_code == 422
        d["boxes"][0]["xy"] = [0, 1, 2000, 9]
        assert put(k, b, d).status_code == 422

    def test_single(self):
        server.items["single"] = {
            "id": "single",
            "images": {"real": next(iter(server.items.values()))["images"]["before"]},
            "first": "A1",
            "mode": "blank",
            "ontology": "v2.1",
        }
        assert assign("single").is_success
        t = get("single", a).json()
        assert t["classes"][0] == "rescue_personnel"
        d = t["data"]
        d.update(view="ground", scanned=True)
        assert put("single", a, d, 0, True).status_code == 200
        label = a.get("/api/export").json()["records"][-1]["label"]
        assert (
            "generation_status" not in label and label["scene"]["viewpoint"] == "ground"
        )

    def test_closed_independent_pair(self):
        key = "isolated-insights"
        template = next(i for i in server.items.values() if i["mode"] == "independent")
        server.items[key] = dict(template, id=key)
        self.addCleanup(server.items.pop, key)
        assert assign(key).is_success
        d = get(key, a).json()["data"]
        d.update(
            scanned=True, revealed=True, status="ambiguous", notes="private example"
        )
        assert put(key, a, d, 0, True).is_success
        assert "private example" not in admin.get("/api/insights").text
        assert "private example" not in admin.get("/api/release").text
        assert b.get("/api/history/" + key).json() == []
        d.update(notes="", status="missing_requested_object")
        assert put(key, b, d, 0, True).is_success
        pair = next(
            r
            for r in admin.get("/api/insights").json()["comparisons"]
            if r["id"] == key
        )
        assert (
            pair["left"]["status"] == "ambiguous"
            and pair["right"]["status"] == "missing_requested_object"
        )
        assert all(
            x["label"].get("pair_id") != key
            or len(x["label"]["annotation"]["annotators"]) == 1
            for x in admin.get("/api/release").json()["records"]
        )
        with server.db.begin() as conn:
            for table in [server.events, server.jobs]:
                conn.execute(table.delete().where(table.c.key == key))

    def test_operations(self):
        u, v = create("ops_first"), create("ops_second")
        key = next(
            k
            for k, i in server.items.items()
            if i["mode"] == "independent" and not k.startswith("sample")
        )
        real_items = server.items.copy()
        real_project = server.project
        self.assertEqual(u.get("/api/insights").status_code, 403)
        self.assertEqual(v.get("/api/release").status_code, 403)
        self.assertEqual(u.get("/api/history/" + key).status_code, 403)
        self.assertEqual(admin.post("/api/members/admin/recover").status_code, 403)
        code = admin.post("/api/members/ops_first/recover").json()["code"]
        self.assertEqual(u.get("/api").status_code, 401)
        pwd = secrets.token_urlsafe()
        payload = {"name": "ops_first", "password": pwd, "invite": code}
        self.assertTrue(u.post("/api/login", json=payload).is_success)
        self.assertEqual(fresh().post("/api/login", json=payload).status_code, 401)
        new = secrets.token_urlsafe()
        self.assertTrue(
            u.post(
                "/api/password", json={"current": pwd, "replacement": new}
            ).is_success
        )
        self.assertEqual(u.get("/api").status_code, 401)
        self.assertTrue(
            u.post("/api/login", json={"name": "ops_first", "password": new}).is_success
        )
        self.assertNotIn(code, admin.get("/api/insights").text)
        self.assertEqual(server.project, real_project)
        self.assertEqual(server.items, real_items)


def tearDownModule():
    server.db.dispose()
    tmp.cleanup()
