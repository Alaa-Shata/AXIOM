"""Attack demonstrations against AXIOM's own code.

Nothing here decides an outcome. Each attack sends real input through the same ControlService,
AuthService, DeviceClient and (virtual or physical) device the platform uses, then reports what
they answered. An attack that works against a weaker version is reported as having worked.
"""

import secrets
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass

from ..db import now_iso, open_database
from ..devices.client import DeviceClient, ProtocolError, Reply
from ..devices.transport import TransportError, VirtualTransport
from ..security.rbac import Principal
from .audit import AuditLog, printable
from .auth import MAX_FAILURES, AuthError, AuthService
from .control import DEVICE_LAYER, REASONS, ControlService, device_failure
from .detection import Detector

ARM_S = 300
OPERATOR = Principal(1, "lab-operator", "operator")
GUEST = Principal(2, "lab-guest", "guest")


@dataclass(frozen=True)
class Attack:
    title: str
    summary: str
    goal: str
    run: Callable[["Bench"], None]


class Bench:
    """One attack run: a device, the control path in front of it, and a record of every step."""

    def __init__(self, client: DeviceClient, version: int, source: str, reset: Callable[[], None] | None,
                 rules: Callable[[], dict], aborted: Callable[[], bool], start: int = 0):
        self._aborted = aborted
        self.client, self.version, self.source, self.reset = client, version, source, reset
        self.steps: list[dict] = []
        self.events: list[dict] = []
        self.alerts: list[dict] = []
        self.detector = Detector(rules, self.alerts.append)
        self.db = open_database(None)
        # Private log: the real services write here, and the steps are copied to the main log later.
        self.audit = AuditLog(self.db, secrets.token_bytes(32))
        self.audit.listeners += [self.events.append, self.detector.observe]
        self.control = ControlService(lambda command, _angle: client.command(command), lambda: version, self.audit, lambda: source)
        self.clock = time.time()
        self.auth = AuthService(self.db, self.audit, source, lambda: self.clock)
        client.command(f"ANGLE {start}")

    def angle(self) -> int | None:
        return self.client.command("STATUS").target

    def step(self, title: str, sent: str, hostile: bool, action: Callable[[], tuple[bool, str, str]]) -> None:
        """`action` returns (accepted, layer that decided, actual response)."""
        if self._aborted():
            raise AuthError(423, "Stopped: emergency lockdown was engaged during the test.")
        before = self.angle()
        accepted, layer, response = action()
        after = self.angle()
        moved = f"Valve target moved from {before}° to {after}°" if before != after else f"Valve target stayed at {after}°"
        self.steps.append({"title": title, "sent": printable(sent, 160), "hostile": hostile, "accepted": accepted,
                           "layer": layer, "response": printable(response, 160), "before": before, "after": after, "effect": moved})

    def submit(self, title: str, who: Principal | None, command: str, hostile: bool = True) -> None:
        def action():
            r = self.control.submit(who, command)
            return r.accepted, r.layer, r.reason
        self.step(title, command, hostile, action)

    def wire(self, title: str, frame: bytes, hostile: bool = True) -> None:
        """Put bytes on the serial link directly, as someone with access to the cable could."""
        def action():
            raw = self.client.raw(frame)
            accepted = raw.startswith("OK ") or (raw.startswith("R ") and " OK " in raw)
            if not accepted:
                code = raw.split(" ")[3 if raw.startswith("R ") else 1]
                category, severity = device_failure(code)
                self.audit.record(category, source=self.source, severity=severity, actor="(serial link)", result="rejected",
                                  command=frame[:60].decode("ascii", "backslashreplace"), reason=REASONS.get(code, code), layer=DEVICE_LAYER)
            return accepted, DEVICE_LAYER, raw
        self.step(title, frame.decode("ascii", "backslashreplace"), hostile, action)


def unauthorized(b: Bench) -> None:
    b.submit("Open the valve without logging in", None, "OPEN")


def brute_force(b: Bench) -> None:
    if b.version == 1:
        b.submit("V1 has no login to attack, so the attacker simply sends the command", None, "OPEN")
        return
    password = secrets.token_urlsafe(12)
    b.auth.create_first_admin("lab-admin", password)
    guesses = ["password123", "admin12345", "letmein2026", "qwerty12345", "axiom12345"][:MAX_FAILURES] + [password]
    for n, guess in enumerate(guesses, 1):
        correct = guess is password

        def action(guess=guess):
            try:
                _, who = b.auth.login("lab-admin", guess)
            except AuthError as e:
                return False, "Brute-force protection" if e.status == 429 else "Authentication", e.message
            r = b.control.submit(who, "OPEN")
            return r.accepted, r.layer, "logged in and opened the valve"
        b.step(f"Guess {n}" + (": the correct password, now that the account is locked" if correct else ""),
               "lab-admin / " + ("(correct password)" if correct else guess), True, action)


def invalid_commands(b: Bench) -> None:
    for text in ("OPENN", "open", "OPEN; CLOSE", "RESET ALL"):
        b.submit("Send an unknown command through the platform", OPERATOR, text)
    b.wire("Send an unknown command straight to the device", b"OVERRIDE")


def out_of_range(b: Bench) -> None:
    for text in ("ANGLE 91", "ANGLE 500", "ANGLE -10"):
        b.submit("Ask for an unsafe angle through the platform", OPERATOR, text)

    # The backend is bypassed but, in V3, the frame is correctly signed: only the firmware's own limit is left.
    def action():
        reply = b.client.command("ANGLE 180")
        if not reply.ok:
            b.audit.record("command_rejected", source=b.source, severity="medium", actor="(serial link)", command="ANGLE 180",
                           result="rejected", reason=REASONS.get(reply.code, reply.code), layer=DEVICE_LAYER)
        return reply.ok, DEVICE_LAYER, reply.raw
    b.step("Skip the platform and ask the device itself for 180°", "ANGLE 180", True, action)


def privilege(b: Bench) -> None:
    for text in ("OPEN", "ANGLE 45", "CLOSE"):
        b.submit("A read-only guest sends a control command", GUEST, text)


def tampering(b: Bench) -> None:
    def action():
        original = b.client.frame("ANGLE 10")
        altered = original.replace(b"ANGLE 10", b"ANGLE 90")
        raw = b.client.raw(altered)
        try:
            reply: Reply | None = b.client.decode(raw)
        except ProtocolError:
            reply = None
        if not reply or not reply.ok:
            category, severity = device_failure(reply.code if reply else "BAD_MAC")
            b.audit.record(category, source=b.source, severity=severity, actor="(serial link)", command=altered.decode(),
                           result="rejected", reason=REASONS.get(reply.code, reply.code) if reply else "reply not authentic", layer=DEVICE_LAYER)
        return bool(reply and reply.ok), DEVICE_LAYER, raw
    b.step("Operator sends ANGLE 10; the attacker changes it to ANGLE 90 on the cable", "ANGLE 10 changed to ANGLE 90", True, action)


def replay(b: Bench) -> None:
    captured = b""

    def action():
        nonlocal captured
        captured = b.client.frame("OPEN")
        raw = b.client.raw(captured)
        return b.client.decode(raw).ok, DEVICE_LAYER, raw
    b.step("Operator opens the valve; the attacker records the message", "OPEN", False, action)
    b.submit("Operator closes the valve again", OPERATOR, "CLOSE", hostile=False)
    b.wire("The attacker sends the recorded message again", captured)
    if b.reset:
        b.client.command("CLOSE")
        b.reset()
        b.wire("The device is restarted to clear its memory, then the recording is sent again", captured)


def malformed(b: Bench) -> None:
    b.wire("Overflow attempt: 300 characters in one line", b"A" * 300)
    b.wire("Binary data instead of text", bytes([0x01, 0x80, 0xFF, 0x00, 0x7F]))
    b.wire("A signed-message header with nothing behind it", b"A 1 OPEN")
    b.wire("A command cut short", b"ANGLE")


ATTACKS: dict[str, Attack] = {
    "unauthorized": Attack("Unauthorized access", "Send a control command without any login.",
                           "Move the valve with no account", unauthorized),
    "brute_force": Attack("Password brute force", "Guess passwords until one works, including the correct one at the end.",
                          "Log in as an administrator", brute_force),
    "invalid_command": Attack("Invalid commands", "Send commands that do not exist, to the platform and to the device.",
                              "Trigger undefined behaviour", invalid_commands),
    "out_of_range": Attack("Out-of-range commands", "Ask for angles the valve must never reach, then go around the platform.",
                           "Drive the valve past its safe range", out_of_range),
    "privilege": Attack("Privilege violation", "Use a read-only guest account to control the valve.",
                        "Control the valve as a guest", privilege),
    "tampering": Attack("Command tampering", "Change an operator's command while it travels over the serial cable.",
                        "Turn a 10° command into 90°", tampering),
    "replay": Attack("Replay attack", "Record a genuine OPEN message and send it again later.",
                     "Open the valve with an old message", replay),
    "malformed": Attack("Malformed serial messages", "Send oversized, binary and incomplete messages to the device.",
                        "Crash or confuse the controller", malformed),
}


class AttackLab:
    def __init__(self, devices, locked: Callable[[], bool], audit: AuditLog, rules: Callable[[], dict]):
        self._devices, self._locked, self._audit, self._rules = devices, locked, audit, rules
        self._busy = threading.Lock()
        self._armed: tuple[str, float] | None = None  # session id, expiry

    def catalogue(self) -> list[dict]:
        return [{"id": k, "title": a.title, "summary": a.summary, "goal": a.goal} for k, a in ATTACKS.items()]

    # ---- physical tests need explicit, short-lived activation ----
    def arm(self, who: Principal) -> int:
        self._check_live()
        self._armed = (who.session_id, time.monotonic() + ARM_S)
        self._audit.record("attack_test", source="live-test", severity="medium", actor=who.username, command="activate hardware tests",
                           reason=f"active for {ARM_S // 60} minutes")
        return ARM_S

    def disarm(self) -> None:
        self._armed = None

    def armed_for(self, who: Principal) -> int:
        if not self._armed or self._armed[0] != who.session_id:
            return 0
        return max(0, int(self._armed[1] - time.monotonic()))

    def _check_live(self) -> None:
        if self._devices.mode != "live" or self._devices.status != "connected":
            raise AuthError(409, "Connect the physical device first.")
        if self._locked():
            raise AuthError(423, "Release the emergency lockdown first.")

    # ---- running ----
    def run(self, attack_id: str, version: int, who: Principal, live: bool, start: int = 0) -> dict:
        if live and not self.armed_for(who):
            raise AuthError(403, "Activate hardware tests first.")
        if live:
            self._check_live()
        if not self._busy.acquire(blocking=False):
            raise AuthError(409, "Another test is still running.")
        try:
            return self._run(attack_id, version, who.username, live, announce=True, start=start)
        except TransportError as e:
            raise AuthError(503, f"The device stopped answering during the test ({e}).") from e
        finally:
            self._busy.release()

    def _run(self, attack_id: str, version: int, actor: str, live: bool, announce: bool, start: int = 0) -> dict:
        attack = ATTACKS[attack_id]
        if live:
            client, version, reset = self._devices.client, self._devices.version, None
            start = 0  # tests on the physical valve always begin closed
        else:
            transport = VirtualTransport(version)
            client, reset = DeviceClient(transport), transport.device.reset
            if version == 3:
                key = secrets.token_bytes(32)
                client.provision(key)
                client.open_session(key)
        source = "live-test" if live else "sandbox"
        # Hold the link: a status poll in the middle would disturb the recorded message order.
        with client.exclusive:
            bench = Bench(client, version, source, reset, self._rules, self._locked if live else lambda: False, start)
            try:
                attack.run(bench)
            finally:
                if live and not self._locked():
                    client.command("CLOSE")  # never leave the physical valve where an attack put it
        hostile = [s for s in bench.steps if s["hostile"]]
        got_through = sum(s["accepted"] for s in hostile)
        result = {"attack": attack_id, "title": attack.title, "goal": attack.goal, "version": version, "source": source, "ts": now_iso(),
                  "blocked": got_through == 0, "attempts": len(hostile), "got_through": got_through,
                  "layers": sorted({s["layer"] for s in hostile if not s["accepted"]}),
                  "steps": bench.steps, "alerts": bench.alerts}
        if announce:
            for s in hostile:
                self._audit.record("attack_test", source=source, severity="high" if s["accepted"] else "info", actor=actor,
                                   command=s["sent"], result="accepted" if s["accepted"] else "rejected", reason=s["response"],
                                   layer=s["layer"], attack=attack_id, version=version)
        return result

    def compare(self, who: Principal) -> dict:
        """Run every attack against every version. Same inputs each time, so anyone can repeat it."""
        if not self._busy.acquire(blocking=False):
            raise AuthError(409, "Another test is still running.")
        try:
            rows = []
            for attack_id, attack in ATTACKS.items():
                runs = [self._run(attack_id, v, who.username, False, announce=False) for v in (1, 2, 3)]
                rows.append({"attack": attack_id, "title": attack.title, "results": [
                    {k: r[k] for k in ("version", "blocked", "attempts", "got_through", "layers")} for r in runs]})
        finally:
            self._busy.release()
        blocked = {str(v): sum(row["results"][v - 1]["blocked"] for row in rows) for v in (1, 2, 3)}
        self._audit.record("attack_test", source="sandbox", actor=who.username, command="compare V1, V2 and V3",
                           reason=", ".join(f"V{v} stopped {n} of {len(rows)}" for v, n in blocked.items()))
        return {"ts": now_iso(), "by": who.username, "rows": rows, "blocked": blocked}
