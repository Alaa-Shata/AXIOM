"""API-level tests: real services, real database, virtual device or a fake serial link."""

import sqlite3
import threading

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend.app.config import Config
from backend.app.devices.transport import TransportError, VirtualTransport
from backend.app.main import create_app
from backend.app.services import auth

ORIGIN = {"origin": "http://localhost:8000"}
PASSWORD = "correct-horse-battery"


class FakeSerial(VirtualTransport):
    """A virtual device behind the live code path, with a cable that can be pulled."""

    kind = "live"
    board = None
    unplugged = False

    def __init__(self, port):
        if FakeSerial.unplugged:
            raise TransportError("cannot open port")
        self.device = FakeSerial.board
        self.device.reset()

    def request(self, line, timeout=2.0):
        if FakeSerial.unplugged:
            raise TransportError("link lost")
        return super().request(line, timeout)


@pytest.fixture
def app(tmp_path):
    FakeSerial.unplugged = False
    FakeSerial.board = VirtualTransport(3).device
    app = create_app(Config(data_dir=tmp_path / "data", port=8000), FakeSerial)
    with TestClient(app, base_url="http://localhost:8000", headers=ORIGIN):
        yield app


def browser(app, username=None) -> TestClient:
    c = TestClient(app, base_url="http://localhost:8000", headers=ORIGIN)
    if username:
        assert c.post("/api/login", json={"username": username, "password": PASSWORD}).status_code == 200
    return c


@pytest.fixture
def admin(app):
    c = browser(app)
    assert c.post("/api/setup", json={"username": "admin", "password": PASSWORD}).status_code == 200
    for role in ("operator", "guest"):
        assert c.post("/api/users", json={"username": role, "password": PASSWORD, "role": role}).status_code == 200
    return c


def valve(c, command):
    return c.post("/api/valve", json={"command": command})


def set_version(admin, version):
    r = admin.post("/api/version", json={"version": version, "password": PASSWORD})
    assert r.status_code == 200, r.text


# ---- accounts ----
def test_setup_runs_once_and_passwords_are_hashed(app, admin, tmp_path):
    assert browser(app).post("/api/setup", json={"username": "evil", "password": PASSWORD}).status_code == 409
    stored = sqlite3.connect(tmp_path / "data" / "cyberguard.sqlite3").execute("select password_hash from users").fetchall()
    assert all(h.startswith("$argon2id$") for (h,) in stored)


def test_password_policy(admin):
    for bad in ("short", "aaaaaaaaaaaa", "newuser-12345", "x" * 200):
        assert admin.post("/api/users", json={"username": "newuser", "password": bad, "role": "guest"}).status_code == 422


def test_lockout_blocks_the_correct_password_and_then_expires(app, admin, monkeypatch):
    c = browser(app)
    wrong = {"username": "operator", "password": "wrong-password"}
    assert [c.post("/api/login", json=wrong).status_code for _ in range(auth.MAX_FAILURES)] == [401] * auth.MAX_FAILURES
    right = {"username": "operator", "password": PASSWORD}
    blocked = c.post("/api/login", json=right)
    assert blocked.status_code == 429 and int(blocked.headers["retry-after"]) > 0
    service = app.state.platform.auth
    real = service._clock
    service._clock = lambda: real() + auth.LOCKOUT_S + 1
    assert c.post("/api/login", json=right).status_code == 200


def test_unknown_usernames_lock_out_the_same_way_and_stay_out_of_the_log(app, admin):
    c = browser(app)
    codes = [c.post("/api/login", json={"username": "hunter2-secret", "password": "x"}).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]
    assert "hunter2-secret" not in admin.get("/api/audit/export/json").text


def test_parallel_guesses_cannot_exceed_the_limit(app, admin):
    codes = []
    threads = [threading.Thread(target=lambda: codes.append(
        browser(app).post("/api/login", json={"username": "guest", "password": "nope-nope"}).status_code)) for _ in range(12)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert codes.count(401) == auth.MAX_FAILURES and codes.count(429) == 12 - auth.MAX_FAILURES


def test_last_admin_is_protected_and_disabling_ends_sessions(app, admin):
    users = {u["username"]: u["id"] for u in admin.get("/api/users").json()}
    assert admin.patch(f"/api/users/{users['admin']}", json={"role": "guest"}).status_code == 409
    assert admin.patch(f"/api/users/{users['admin']}", json={"active": False}).status_code == 409
    operator = browser(app, "operator")
    assert operator.get("/api/state").status_code == 200
    admin.patch(f"/api/users/{users['operator']}", json={"active": False})
    assert operator.get("/api/state").status_code == 401


def test_sessions_can_be_ended_and_expire(app, admin):
    guest = browser(app, "guest")
    session = next(s for s in admin.get("/api/sessions").json() if s["username"] == "guest")
    assert "token" not in str(session)
    assert admin.delete(f"/api/sessions/{session['id']}").status_code == 200
    assert guest.get("/api/state").status_code == 401
    service = app.state.platform.auth
    real = service._clock
    service._clock = lambda: real() + auth.IDLE_S + 1
    assert admin.get("/api/state").status_code == 401


# ---- authorization ----
def test_every_route_enforces_its_role(app, admin):
    admin_only = [("GET", "/api/users"), ("GET", "/api/sessions"), ("GET", "/api/device/ports"), ("GET", "/api/device/log"),
                  ("GET", "/api/audit/export/csv"), ("POST", "/api/device/disconnect"), ("POST", "/api/device/simulation"),
                  ("POST", "/api/attacks/disarm"), ("DELETE", "/api/sessions/x")]
    operator_up = [("GET", "/api/audit"), ("GET", "/api/audit/verify"), ("GET", "/api/attacks"), ("POST", "/api/alerts/1/acknowledge")]
    anonymous, guest, operator = browser(app), browser(app, "guest"), browser(app, "operator")
    for method, path in admin_only + operator_up + [("GET", "/api/state"), ("GET", "/api/events"), ("GET", "/api/analytics")]:
        assert anonymous.request(method, path).status_code == 401, path
    for method, path in admin_only + operator_up:
        assert guest.request(method, path).status_code == 403, path
    for method, path in admin_only:
        assert operator.request(method, path).status_code == 403, path
    bodies = {"/api/version": {"version": 1}, "/api/lockdown/release": {"password": PASSWORD}, "/api/attacks/arm": {"password": PASSWORD},
              "/api/device/connect": {"port": "COM3"}, "/api/device/calibration": {"us_closed": 1000, "us_open": 2000},
              "/api/users": {"username": "abc", "password": PASSWORD, "role": "admin"}}
    for path, body in bodies.items():
        assert operator.post(path, json=body).status_code == 403, path
    assert operator.put("/api/rules", json={}).status_code == 403
    assert operator.put("/api/operator-limit", json={"operator_max": 90}).status_code == 403


def test_every_route_needs_a_login_unless_listed(app):
    """A new route added without a permission check fails here."""
    public = {"/api/me", "/api/setup", "/api/login", "/api/valve", "/{path:path}"}
    anonymous = browser(app)
    checked = 0
    for route in app.routes:
        if not hasattr(route, "methods") or route.path in public:
            continue
        path = route.path.replace("{user_id}", "1").replace("{alert_id}", "1").replace("{session_id}", "x").replace("{kind}", "csv")
        for method in route.methods - {"HEAD"}:
            r = anonymous.request(method, path, json={} if method != "GET" else None)
            assert r.status_code == 401, (method, route.path, r.status_code)
            checked += 1
    assert checked > 20


def test_foreign_origin_and_host_are_refused(app, admin):
    assert admin.post("/api/valve", json={"command": "OPEN"}, headers={"origin": "http://localhost:9999"}).status_code == 403
    assert admin.get("/api/state", headers={"host": "evil.example"}).status_code == 400
    bare = TestClient(app, base_url="http://localhost:8000", cookies=admin.cookies)
    assert bare.post("/api/valve", json={"command": "OPEN"}).status_code == 403


# ---- versions ----
def test_v1_has_no_access_control_but_validates(app, admin):
    set_version(admin, 1)
    anonymous = browser(app)
    assert valve(anonymous, "OPEN").json()["accepted"]
    assert valve(anonymous, "ANGLE 45").json()["target"] == 45
    for bad in ("ANGLE 91", "ANGLE -1", "ANGLE 4.5", "ANGLE ٣", "open", "OPEN\n", "", "LOCK", "CAL 1000 2000", "x" * 200):
        r = valve(anonymous, bad)
        assert r.status_code == 422 and not r.json()["accepted"], bad
    assert admin.get("/api/state").json()["device"]["acknowledged"] == 45


@pytest.mark.parametrize("version", [2, 3])
def test_access_control(app, admin, version):
    set_version(admin, version)
    assert valve(browser(app), "OPEN").status_code == 401
    guest = browser(app, "guest")
    assert valve(guest, "OPEN").status_code == 403
    assert valve(guest, "STATUS").status_code == 200
    operator = browser(app, "operator")
    assert valve(operator, "OPEN").json()["accepted"]
    admin.put("/api/operator-limit", json={"operator_max": 60})
    assert valve(operator, "ANGLE 61").status_code == 403
    assert valve(operator, "ANGLE 60").json()["accepted"]
    assert valve(admin, "ANGLE 61").json()["accepted"]


def test_lowering_the_version_needs_the_password(admin):
    assert admin.post("/api/version", json={"version": 1}).status_code == 403
    assert admin.post("/api/version", json={"version": 1, "password": "wrong"}).status_code == 403
    assert admin.get("/api/state").json()["device"]["version"] == 3
    set_version(admin, 1)
    assert admin.post("/api/version", json={"version": 3}).status_code == 200


# ---- lockdown ----
@pytest.mark.parametrize("version", [1, 2, 3])
def test_lockdown(app, admin, version):
    set_version(admin, version)
    valve(admin, "OPEN")
    assert browser(app, "guest").post("/api/lockdown", json={}).status_code == 403
    operator = browser(app, "operator")
    state = operator.post("/api/lockdown", json={}).json()
    assert state["active"] and state["device_confirmed"]
    device = admin.get("/api/state").json()["device"]
    assert device["acknowledged"] == device["requested"] == 0
    assert valve(admin, "OPEN").status_code == 423
    assert operator.post("/api/lockdown/release", json={"password": PASSWORD}).status_code == 403
    assert admin.post("/api/lockdown/release", json={"password": "wrong"}).status_code == 403
    set_version(admin, 2 if version != 2 else 1)  # changing the device must not be a way out
    assert valve(admin, "OPEN").status_code == 423
    assert admin.post("/api/lockdown/release", json={"password": PASSWORD}).status_code == 200
    assert valve(admin, "OPEN").json()["accepted"]


def test_lockdown_survives_a_backend_restart(tmp_path):
    config = Config(data_dir=tmp_path / "data", port=8000)
    with TestClient(create_app(config, FakeSerial), base_url="http://localhost:8000", headers=ORIGIN) as c:
        c.post("/api/setup", json={"username": "admin", "password": PASSWORD})
        c.post("/api/lockdown", json={})
    with TestClient(create_app(config, FakeSerial), base_url="http://localhost:8000", headers=ORIGIN) as c:
        c.post("/api/login", json={"username": "admin", "password": PASSWORD})
        state = c.get("/api/state").json()
        assert state["lockdown"]["active"] and state["device"]["device_locked"]
        assert c.get("/api/audit/verify").json()["intact"]


# ---- detection ----
def test_repeated_violations_raise_an_alert(app, admin):
    guest = browser(app, "guest")
    for _ in range(3):
        valve(guest, "OPEN")
    assert [a["rule"] for a in guest.get("/api/alerts").json()] == ["privilege_abuse"]
    assert guest.get("/api/state").json()["threat"]["level"] != "normal"
    assert guest.post("/api/alerts/1/acknowledge").status_code == 403
    assert browser(app, "operator").post("/api/alerts/1/acknowledge").json()["acknowledged_by"] == "operator"


def test_wire_attack_triggers_automatic_lockdown(app, admin, monkeypatch):
    client = app.state.platform.devices.client
    original = client.frame
    monkeypatch.setattr(client, "frame", lambda c: original(c).replace(b"ANGLE 10", b"ANGLE 90"))
    for _ in range(2):
        r = valve(admin, "ANGLE 10")
        assert r.status_code == 409 and r.json()["layer"] == "Device firmware"
    state = admin.get("/api/state").json()
    assert state["lockdown"]["active"] and state["lockdown"]["actor"] == "threat detection"
    assert state["device"]["device_locked"] and state["threat"]["level"] == "critical"


def test_rules_are_configurable_and_validated(app, admin):
    assert admin.put("/api/rules", json={"privilege_abuse": {"threshold": 0}}).status_code == 422
    assert admin.put("/api/rules", json={"nope": {"threshold": 1}}).status_code == 422
    assert admin.put("/api/rules", json={"privilege_abuse": {"threshold": 1, "lockdown": True}}).status_code == 200
    valve(browser(app, "guest"), "OPEN")
    assert admin.get("/api/state").json()["lockdown"]["active"]


# ---- audit ----
def test_audit_detects_changes_removal_and_truncation(app, admin, tmp_path):
    valve(admin, "OPEN")
    valve(admin, "CLOSE")
    assert admin.get("/api/audit/verify").json()["intact"]
    path = tmp_path / "data" / "cyberguard.sqlite3"

    def tampered(sql):
        with sqlite3.connect(path) as db:
            rows = db.execute("select * from audit_events").fetchall()
            db.execute(sql)
        result = admin.get("/api/audit/verify").json()
        with sqlite3.connect(path) as db:
            db.execute("delete from audit_events")
            db.executemany(f"insert into audit_events values ({','.join('?' * len(rows[0]))})", rows)
        assert admin.get("/api/audit/verify").json()["intact"]
        return not result["intact"]

    assert tampered("update audit_events set actor='nobody' where id=2")
    assert tampered("delete from audit_events where id=2")
    assert tampered("delete from audit_events where id=(select max(id) from audit_events)")
    assert tampered("delete from audit_events")


def test_audit_search_export_and_secrecy(app, admin):
    valve(admin, "=HYPERLINK(1)")
    found = admin.get("/api/audit", params={"search": "HYPERLINK", "category": "command_rejected"}).json()["events"]
    assert len(found) == 1 and found[0]["actor"] == "admin"
    assert admin.get("/api/audit", params={"search": "%"}).json()["events"] == []
    assert "'=HYPERLINK" in admin.get("/api/audit/export/csv").text
    text = admin.get("/api/audit/export/json").text
    assert PASSWORD not in text and admin.cookies["axiom_session"] not in text


def test_guests_do_not_see_identities(app, admin):
    valve(admin, "OPEN")
    assert {e["actor"] for e in browser(app, "guest").get("/api/events").json()} == {""}


# ---- attack lab ----
def test_comparison_matches_what_each_version_really_stops(app, admin):
    r = admin.post("/api/attacks/compare").json()
    blocked = {row["attack"]: [x["blocked"] for x in row["results"]] for row in r["rows"]}
    assert blocked == {
        "unauthorized": [False, True, True], "brute_force": [False, True, True], "invalid_command": [True] * 3,
        "out_of_range": [True] * 3, "privilege": [False, True, True], "tampering": [False, False, True],
        "replay": [False, False, True], "malformed": [True] * 3,
    }
    again = admin.post("/api/attacks/compare").json()
    assert again["rows"] == r["rows"]
    assert admin.get("/api/analytics").json()["comparison"]["blocked"] == again["blocked"]


def test_cyber_range_starts_every_version_from_the_same_position(app, admin):
    valve(admin, "ANGLE 20")

    def run(attack, version, start=45):
        r = admin.post("/api/attacks/run", json={"attack": attack, "version": version, "start_angle": start})
        assert r.status_code == 200, r.text
        return r.json()

    for attack in ("unauthorized", "brute_force", "privilege", "tampering", "replay", "out_of_range"):
        runs = [run(attack, v) for v in (1, 2, 3)]
        assert {r["steps"][0]["before"] for r in runs} == {45} and {r["source"] for r in runs} == {"sandbox"}
        assert runs[2]["blocked"] and runs[2]["layers"]
    assert run("privilege", 1)["steps"][-1]["after"] == 0  # V1 lets a guest interrupt the supply
    assert run("tampering", 2)["steps"][0]["after"] == 90
    for bad in (91, -1):
        assert admin.post("/api/attacks/run", json={"attack": "replay", "start_angle": bad}).status_code == 422
    assert admin.get("/api/state").json()["device"]["acknowledged"] == 20


def test_sandbox_leaves_the_real_system_alone(app, admin):
    valve(admin, "ANGLE 30")
    run = admin.post("/api/attacks/run", json={"attack": "tampering", "version": 2}).json()
    assert not run["blocked"] and run["steps"][0]["after"] == 90
    run = admin.post("/api/attacks/run", json={"attack": "replay", "version": 3}).json()
    assert run["blocked"] and [a["rule"] for a in run["alerts"]] == ["wire_attack"]
    state = admin.get("/api/state").json()
    assert state["device"]["acknowledged"] == 30 and not state["lockdown"]["active"] and state["threat"]["level"] == "normal"


# ---- live hardware path ----
def live(admin, **options):
    return admin.post("/api/device/connect", json={"port": "COM3", **options})


def test_live_connection_lifecycle(app, admin):
    assert live(admin).json()["code"] == "needs_provisioning"
    assert admin.get("/api/state").json()["device"]["status"] == "error"
    assert valve(admin, "OPEN").status_code == 503  # no simulated answer takes over
    assert live(admin, provision=True).status_code == 403
    r = live(admin, provision=True, password=PASSWORD)
    assert r.status_code == 200 and r.json()["device"]["mode"] == "live" and r.json()["device"]["version"] == 3
    log = admin.get("/api/device/log").text
    assert "KEY [redacted]" in log
    assert valve(admin, "OPEN").json()["accepted"]
    assert admin.post("/api/version", json={"version": 1, "password": PASSWORD}).status_code == 409

    devices = app.state.platform.devices
    FakeSerial.unplugged = True
    assert valve(admin, "CLOSE").status_code == 503
    state = admin.get("/api/state").json()["device"]
    assert state["status"] == "lost" and state["acknowledged"] is None and state["mode"] == "live"
    devices.supervise()
    assert devices.status == "lost"
    FakeSerial.unplugged = False
    devices.supervise()
    assert devices.status == "connected" and valve(admin, "CLOSE").json()["accepted"]


def test_reconnect_refuses_a_downgraded_board(app, admin):
    live(admin, provision=True, password=PASSWORD)
    FakeSerial.unplugged = True
    valve(admin, "OPEN")
    FakeSerial.unplugged, FakeSerial.board = False, VirtualTransport(1).device
    app.state.platform.devices.supervise()
    assert admin.get("/api/state").json()["device"]["status"] == "error"
    assert "downgrade" in {a["rule"] for a in admin.get("/api/alerts").json()}
    assert live(admin).json()["code"] == "needs_demo_profile"
    assert live(admin, demo_profile=True, password=PASSWORD).json()["device"]["demo_profile"]
    assert valve(browser(app), "OPEN").status_code == 401  # V1, but the physical valve still needs a login


def test_unknown_board_key_is_refused(app, admin):
    FakeSerial.board.receive(b"KEY " + b"11" * 32)
    assert live(admin).json()["code"] == "unknown_key"


def test_lockdown_with_a_lost_device_is_honest_and_applied_on_return(app, admin):
    live(admin, provision=True, password=PASSWORD)
    valve(admin, "OPEN")
    FakeSerial.unplugged = True
    state = admin.post("/api/lockdown", json={}).json()
    assert state["active"] and not state["device_confirmed"]
    assert admin.post("/api/lockdown/release", json={"password": PASSWORD}).status_code == 503
    FakeSerial.unplugged = False
    app.state.platform.devices.supervise()
    assert FakeSerial.board.locked and admin.get("/api/state").json()["lockdown"]["device_confirmed"]


def test_live_attacks_need_activation_and_leave_the_valve_closed(app, admin):
    body = {"attack": "replay", "version": 1, "live": True}
    assert admin.post("/api/attacks/run", json=body).status_code == 403
    assert admin.post("/api/attacks/arm", json={"password": PASSWORD}).status_code == 409  # simulation mode
    live(admin, provision=True, password=PASSWORD)
    assert admin.post("/api/attacks/arm", json={"password": PASSWORD}).status_code == 200
    assert browser(app, "operator").post("/api/attacks/run", json=body).status_code == 403
    run = admin.post("/api/attacks/run", json=body).json()
    assert run["version"] == 3 and run["source"] == "live-test" and run["blocked"]
    assert FakeSerial.board.target == 0
    assert valve(admin, "OPEN").json()["accepted"]


# ---- live updates ----
def test_websocket(app, admin):
    with admin.websocket_connect("ws://localhost:8000/ws", headers=ORIGIN) as ws:
        assert ws.receive_json()["topic"] == "state"
        valve(admin, "ANGLE 20")
        topics = {}
        while not {"device", "event", "serial"} <= set(topics):
            m = ws.receive_json()
            topics[m["topic"]] = m["data"]
        assert topics["device"] == {"kind": "accepted", "command": "ANGLE 20", "code": "OK", "target": 20, "source": "simulation"}
    for client, headers in ((browser(app), ORIGIN), (admin, {"origin": "http://evil.example"})):
        with pytest.raises(WebSocketDisconnect), client.websocket_connect("ws://localhost:8000/ws", headers=headers):
            pass
