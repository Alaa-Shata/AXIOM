"""Live mode end to end on the PC: HTTP API, security layers, serial client and the compiled V3 firmware.
Only the USB cable, the UNO pins and the servo itself are missing."""

import pytest
from fastapi.testclient import TestClient

from backend.app.config import Config
from backend.app.devices.transport import TransportError
from backend.app.main import create_app

ORIGIN = {"origin": "http://localhost:8000"}
PASSWORD = "correct-horse-battery"


class Cable:
    """A serial port with the compiled firmware at the other end. Opening it resets the board, as on an UNO."""

    kind = "live"
    board = None
    unplugged = False

    def __init__(self, port):
        if Cable.unplugged:
            raise TransportError("cannot open port")
        Cable.board.reset()

    def request(self, line, timeout=2.0):
        if Cable.unplugged:
            raise TransportError("link lost")
        return Cable.board.request(line, timeout)

    def close(self):
        pass


@pytest.fixture
def rig(firmware, tmp_path):
    Cable.board, Cable.unplugged = firmware(3), False
    app = create_app(Config(data_dir=tmp_path / "data", port=8000), Cable)
    with TestClient(app, base_url="http://localhost:8000", headers=ORIGIN) as admin:
        admin.post("/api/setup", json={"username": "admin", "password": PASSWORD})
        admin.post("/api/users", json={"username": "guest", "password": PASSWORD, "role": "guest"})
        r = admin.post("/api/device/connect", json={"port": "COM3", "provision": True, "password": PASSWORD})
        assert r.status_code == 200 and r.json()["device"]["mode"] == "live", r.text
        yield app, admin, Cable.board


def send(c, command):
    return c.post("/api/valve", json={"command": command})


def pulse(angle):
    return 1000 + angle * 1000 // 90


def test_twin_angle_and_servo_pulse_follow_every_command(rig):
    _, admin, board = rig
    for command, angle in [*((f"ANGLE {a}", a) for a in (0, 15, 45, 90, 30, 75, 0)), ("OPEN", 90), ("CLOSE", 0)]:
        assert send(admin, command).json()["target"] == angle
        device = admin.get("/api/state").json()["device"]
        assert device["acknowledged"] == angle and device["measured"] is None
        assert board.status()["us"] == pulse(angle)
        assert board.status()["green"] == 1 or (board.advance(1) or board.status()["green"] == 1)


def test_rejected_commands_never_move_the_servo(rig):
    app, admin, board = rig
    send(admin, "ANGLE 45")
    moves = board.status()["moves"]
    for bad in ("ANGLE 91", "ANGLE 180", "ANGLE -1", "ANGLE -90", "ANGLE 4.5", "ANGLE", "SPIN"):
        assert send(admin, bad).status_code == 422, bad
    with_guest = TestClient(app, base_url="http://localhost:8000", headers=ORIGIN)
    assert send(with_guest, "OPEN").status_code == 401
    with_guest.post("/api/login", json={"username": "guest", "password": PASSWORD})
    assert send(with_guest, "OPEN").status_code == 403
    client = app.state.platform.devices.client
    frame = client.frame("ANGLE 46")
    assert client.transport.request(frame.replace(b"ANGLE 46", b"ANGLE 90")).find("BAD_MAC") > 0  # tampered
    assert admin.get("/api/state").json()["device"]["acknowledged"] == 45
    assert board.status()["moves"] == moves and board.status()["us"] == pulse(45)
    board.advance(1)
    assert board.status()["red"] == 1 and board.status()["buzzer"] == 1


def test_replay_is_refused_by_the_board(rig):
    app, admin, board = rig
    client = app.state.platform.devices.client
    frame = client.frame("ANGLE 60")
    assert " OK " in client.transport.request(frame)
    moves = board.status()["moves"]
    assert "REPLAY" in client.transport.request(frame)
    assert board.status()["moves"] == moves


def test_lockdown_and_disconnection(rig):
    app, admin, board = rig
    send(admin, "OPEN")
    assert admin.post("/api/lockdown", json={}).json()["device_confirmed"]
    board.advance(1)
    assert board.status()["us"] == 1000 and board.status()["red"] == 1
    assert send(admin, "OPEN").status_code == 423 and board.status()["us"] == 1000
    admin.post("/api/lockdown/release", json={"password": PASSWORD})
    assert send(admin, "ANGLE 30").json()["accepted"]
    Cable.unplugged = True
    assert send(admin, "OPEN").status_code == 503
    device = admin.get("/api/state").json()["device"]
    assert device["status"] == "lost" and device["acknowledged"] is None and device["mode"] == "live"
    assert board.status()["us"] == pulse(30)
    Cable.unplugged = False
    app.state.platform.devices.supervise()
    device = admin.get("/api/state").json()["device"]
    assert device["status"] == "connected" and device["acknowledged"] == 0  # the board restarted closed
