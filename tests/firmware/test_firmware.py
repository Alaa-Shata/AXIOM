"""The compiled firmware core, driven by the real backend client and compared with the virtual device."""

import hashlib
import hmac

import pytest

from backend.app.devices.client import DeviceClient, ProtocolError, tag
from simulator.virtual_device import VirtualDevice

KEY = bytes(range(32))

PLAIN_LINES = [
    b"HELLO", b"HELLO ", b"OPEN", b"CLOSE", b"ANGLE 0", b"ANGLE 45", b"ANGLE 90", b"ANGLE 91", b"ANGLE 180", b"ANGLE 99999",
    b"ANGLE 999999999999", b"ANGLE -1", b"ANGLE -0", b"ANGLE", b"ANGLE ", b"ANGLE 045", b"ANGLE 00", b"ANGLE 4 5", b"ANGLE  45",
    b"ANGLE 4.5", b"ANGLE +5", b"ANGLE abc", b"ANGLE -", b"OPEN ", b"OPEN 1", b" OPEN", b"open", b"STATUS", b"STATUS now",
    b"ALERT", b"CAL 1000 2000", b"KEY 00", b"SES 00", b"A 1 OPEN", b"LOCK", b"OPEN", b"ANGLE 10", b"ANGLE 91", b"CLOSE", b"STATUS",
    b"UNLOCK", b"OPEN", b"OPEN\r", b"OP\rEN", b"OPEN\r\r", b"\x00OPEN", b"\xff\xfe", b"OPEN\t", b"A" * 79, b"A" * 80, b"A" * 300, b"B" * 78 + b"\r",
]


@pytest.mark.parametrize("version", [1, 2, 3])
def test_virtual_device_matches_firmware_on_plain_lines(firmware, version):
    fw = firmware(version)
    virtual = VirtualDevice(version)
    for line in PLAIN_LINES:
        assert fw.request(line) == virtual.receive(line), line


def test_virtual_device_matches_firmware_on_signed_lines(firmware):
    fw = firmware(3)
    virtual = VirtualDevice(3)

    def both(line: bytes) -> str:
        a, b = fw.request(line), virtual.receive(line)
        assert a == b, line
        return a

    nonce = "ab" * 16
    assert both(f"SES {nonce}".encode()) == "ERR NOT_PROVISIONED"
    assert both(b"KEY " + KEY.hex().encode()) == "OK KEY"
    assert both(b"KEY " + KEY.hex().encode()) == "ERR ALREADY_PROVISIONED"
    both(b"HELLO")
    assert both(b"A 1 OPEN " + b"0" * 32) == "ERR NO_SESSION"
    for bad in (b"SES ", b"SES " + b"AB" * 16, b"SES " + b"ab" * 17):
        assert both(bad) == "ERR BAD_ARG"
    assert both(f"SES {nonce}".encode()).startswith("SES 1 1 ")
    session = hmac.new(KEY, f"CG3|K|{nonce}|1|1".encode(), hashlib.sha256).digest()

    def signed(seq, cmd):
        return f"A {seq} {cmd} {tag(session, f'CG3|C|{seq}|{cmd}')}".encode()

    for seq, cmd in enumerate(["OPEN", "ANGLE 45", "ANGLE 91", "ANGLE -5", "ANGLE", "NOPE", "ALERT", "CAL 1100 1900", "CAL 2000 1000", "CAL 900 2100",
                               "CAL 1000 1100", "CAL 999 2000", "CAL 1000", "CAL 1000 2000 3000", "CAL 100000 2000", "CAL -0 2000",
                               "LOCK", "OPEN", "CLOSE", "STATUS", "UNLOCK", "OPEN", "HELLO", "KEY 00"], 1):
        assert both(signed(seq, cmd)).startswith(f"R {seq} "), cmd
    assert both(signed(5, "OPEN")) == "ERR REPLAY"
    assert both(signed(100, "OPEN")[:-1] + b"g") == "ERR MALFORMED"
    assert both(signed(100, "OPEN").replace(b"OPEN", b"CLOSE")) == "ERR BAD_MAC"
    assert both(signed(100, "OPEN").replace(b"100", b"101")) == "ERR BAD_MAC"
    assert both(signed(4294967296, "OPEN")) == "ERR MALFORMED"
    assert both(signed("0100", "OPEN")) == "ERR MALFORMED"
    assert both(b"A  " + b"0" * 32) == "ERR MALFORMED"
    assert both(b"A 100 OPEN") == "ERR MALFORMED"
    assert both(signed(4294967295, "CLOSE")).startswith("R 4294967295 OK")
    assert both(signed(4294967295, "CLOSE")) == "ERR REPLAY"
    # After a restart the same nonce gives a different key, so nothing recorded works again.
    fw.reset()
    virtual.reset()
    assert both(signed(1, "OPEN")) == "ERR NO_SESSION"
    assert both(f"SES {nonce}".encode()).startswith("SES 2 1 ")
    assert both(signed(1, "OPEN")) == "ERR BAD_MAC"


def connect(fw) -> DeviceClient:
    client = DeviceClient(fw)
    if not client.identity.provisioned:
        client.provision(KEY)
    client.open_session(KEY)
    return client


def test_backend_client_controls_firmware(firmware):
    for version in (1, 2):
        fw = firmware(version)
        assert fw.boot_lines == ["EVT BOOT AXIOM"]
        client = DeviceClient(fw)
        assert client.identity.version == version
        assert client.command("ANGLE 30").target == 30
    fw = firmware(3)
    client = connect(fw)
    assert client.command("ANGLE 30").target == 30
    fw.reset()  # the client notices and opens a new session by itself
    assert client.command("OPEN").target == 90
    with pytest.raises(ProtocolError):
        client.open_session(b"\x01" * 32)


def test_indicators_and_lockdown_position(firmware):
    fw = firmware(2)
    assert fw.status()["us"] == 1000
    fw.request(b"OPEN")
    s = fw.status()
    assert (s["green"], s["red"], s["buzzer"]) == (1, 0, 0)
    assert s["us"] == 2000
    fw.advance(801)
    assert fw.status()["green"] == 0
    fw.request(b"ANGLE 200")
    s = fw.status()
    assert (s["green"], s["red"], s["buzzer"]) == (0, 1, 1)
    fw.advance(400)
    assert (fw.status()["red"], fw.status()["buzzer"]) == (1, 0)
    fw.advance(500)
    assert fw.status()["red"] == 0
    fw.request(b"LOCK")
    fw.advance(11000)
    s = fw.status()
    assert (s["green"], s["red"], s["buzzer"], s["us"]) == (0, 1, 0, 1000)
    fw.request(b"STATUS")
    assert fw.status()["green"] == 0


def test_v3_lockdown_survives_reset_and_calibration_persists(firmware):
    fw = firmware(3)
    client = connect(fw)
    assert client.command("CAL 1900 1100").ok
    assert client.command("LOCK").locked
    fw.reset()
    assert client.command("STATUS").locked
    assert client.command("OPEN").code == "LOCKED"
    assert fw.status()["us"] == 1900
    assert client.command("UNLOCK").ok and client.command("OPEN").ok


def test_boot_counter_survives_one_torn_copy_and_fails_closed_on_two(firmware):
    fw = firmware(3)
    connect(fw)
    fw.reset()  # boot 2 is now in the first copy, boot 1 in the second
    for addr in range(40, 44):
        fw.control(f"W {addr} 119")  # a write of boot 2 that was cut short
    fw.reset()
    assert fw.request(b"SES " + b"ab" * 16).startswith("SES 2 ")
    for addr in (40, 48):
        fw.control(f"W {addr} 119")
    fw.reset()
    assert fw.request(b"SES " + b"ab" * 16) == "ERR STORAGE"


def test_partial_line_is_dropped(firmware):
    fw = firmware(1)
    fw.feed(b"ANGLE 9")
    assert fw.advance(1100) == ["EVT RX_TIMEOUT"]
    assert fw.request(b"STATUS").startswith("OK STATUS")


def test_session_requests_do_not_wear_the_eeprom(firmware):
    fw = firmware(3)
    connect(fw)
    before = fw.status()["writes"]
    for _ in range(50):
        fw.request(b"SES " + b"ab" * 16)
    assert fw.status()["writes"] == before


def test_host_mac_matches_rfc_4231():
    """Case 2 of RFC 4231. The firmware is checked against the same host code above."""
    assert tag(b"Jefe", "what do ya want for nothing?") == "5bdcc146bf60754e6a042426089575c7"


SEQUENCE = [0, 15, 45, 90, 30, 75, 0]


def expected_pulse(angle: int) -> int:
    """map(angle, 0, 90, 1000, 2000) as in the sketch that moved the physical servo."""
    return angle * (2000 - 1000) // 90 + 1000


@pytest.mark.parametrize("version", [1, 2, 3])
def test_servo_uses_the_tested_mapping(firmware, version):
    fw = firmware(version)
    client = connect(fw) if version == 3 else DeviceClient(fw)
    virtual = VirtualDevice(version)
    assert fw.status()["us"] == 1000  # closed after start
    for angle in [*range(91), *SEQUENCE]:
        reply = client.command(f"ANGLE {angle}")
        assert reply.ok and reply.target == angle
        virtual.target = angle
        assert fw.status()["us"] == expected_pulse(angle) == virtual.pulse_us, angle
    # One command, one pulse change: no step through zero or any other position.
    client.command("ANGLE 30")
    before = fw.status()["moves"]
    client.command("ANGLE 75")
    fw.advance(3000)
    assert fw.status()["moves"] == before + 1
    for bad in ("ANGLE 91", "ANGLE 180", "ANGLE -1", "ANGLE -45", "ANGLE 4.5", "ANGLE"):
        assert not client.command(bad).ok
        assert fw.status()["us"] == expected_pulse(75), bad
    assert client.command("OPEN").target == 90 and fw.status()["us"] == 2000
    assert client.command("CLOSE").target == 0 and fw.status()["us"] == 1000


def test_calibration_cannot_leave_the_tested_range(firmware):
    fw = firmware(3)
    client = connect(fw)
    for bad in ("CAL 999 2000", "CAL 1000 2001", "CAL 500 2500"):
        assert client.command(bad).code == "RANGE"
    assert client.command("OPEN").ok and fw.status()["us"] == 2000
