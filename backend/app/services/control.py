"""The command path. Every valve command, from any module, passes through submit()."""

import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field

from ..devices.client import ProtocolError, Reply
from ..devices.manager import DeviceUnavailable
from ..security.rbac import Principal
from .audit import AuditLog

NUMBER = re.compile(r"0|[1-9][0-9]{0,2}")
DEVICE_LAYER = "Device firmware"
REASONS = {
    "TOO_LONG": "message longer than the device buffer", "MALFORMED": "malformed message", "BAD_CMD": "unknown command",
    "BAD_ARG": "invalid argument", "RANGE": "angle outside 0 to 90 degrees", "LOCKED": "emergency lockdown is active",
    "AUTH_REQUIRED": "unsigned command", "NO_SESSION": "no authenticated session", "BAD_MAC": "authentication tag did not verify",
    "REPLAY": "command counter already used", "STORAGE": "device counter storage failed its integrity check",
}


class Blocked(Exception):
    def __init__(self, layer: str, reason: str, status: int, category: str = "command_rejected", severity: str = "low"):
        super().__init__(reason)
        self.layer, self.reason, self.status, self.category, self.severity = layer, reason, status, category, severity


@dataclass
class Result:
    accepted: bool
    command: str
    layer: str
    reason: str
    status: int = 200
    code: str = "OK"
    target: int | None = None
    passed: list[str] = field(default_factory=list)  # layers that let the command through

    def public(self) -> dict:
        return {k: getattr(self, k) for k in ("accepted", "command", "layer", "reason", "code", "target", "passed")}


def parse_command(text: str) -> tuple[str, int | None]:
    """Return the canonical command and the angle it asks for."""
    word, space, arg = text.partition(" ")
    if text in ("OPEN", "CLOSE", "STATUS"):
        return text, {"OPEN": 90, "CLOSE": 0}.get(text)
    if word == "ANGLE" and space:
        if re.fullmatch(r"-?[0-9]{1,6}", arg) and not (NUMBER.fullmatch(arg) and int(arg) <= 90):
            raise Blocked("Input validation", "angle outside 0 to 90 degrees", 422, severity="medium")
        if NUMBER.fullmatch(arg):
            return f"ANGLE {int(arg)}", int(arg)
        raise Blocked("Input validation", "ANGLE needs a whole number from 0 to 90", 422)
    raise Blocked("Input validation", "unknown command", 422)


def device_failure(code: str) -> tuple[str, str]:
    """Audit category and severity for a device error code."""
    if code == "BAD_MAC":
        return "integrity_failure", "high"
    if code == "REPLAY":
        return "replay", "high"
    return "command_rejected", "medium" if code in ("RANGE", "LOCKED", "AUTH_REQUIRED") else "low"


class ControlService:
    """`send` delivers a validated command to a device; the sandbox and the real system differ only there."""

    def __init__(self, send: Callable[[str, int | None], Reply], version: Callable[[], int], audit: AuditLog,
                 source: Callable[[], str], locked: Callable[[], bool] = lambda: False,
                 login_required: Callable[[], bool] = lambda: False, operator_max: Callable[[], int] = lambda: 90):
        self._send, self._version, self._audit, self._source = send, version, audit, source
        self._locked, self._login_required, self._operator_max = locked, login_required, operator_max
        self._last_alert = float("-inf")

    def submit(self, principal: Principal | None, text: str) -> Result:
        passed: list[str] = []
        actor = principal.username if principal else "(anonymous)"
        version = self._version()
        try:
            if version >= 2 or self._login_required():
                if not principal:
                    raise Blocked("Authentication", "login required", 401, "access_denied", "medium")
                passed.append("Authentication")
                if not principal.can("view" if text == "STATUS" else "control"):
                    raise Blocked("Role authorization", f"the {principal.role} role is read-only", 403, "access_denied", "medium")
                passed.append("Role authorization")
            command, angle = parse_command(text)
            if principal and principal.role == "operator" and version >= 2 and angle is not None and angle > self._operator_max():
                passed.remove("Role authorization")
                raise Blocked("Role authorization", f"operators may open the valve to {self._operator_max()} degrees at most",
                              403, "access_denied", "medium")
            passed.append("Input validation")
            if command != "STATUS" and self._locked():
                raise Blocked("Emergency lockdown", "emergency lockdown is active", 423, severity="medium")
            if command != "STATUS":
                passed.append("Emergency lockdown")
            try:
                reply = self._send(command, angle)
            except DeviceUnavailable as e:
                self._audit.record("device", source=self._source(), severity="low", actor=actor, command=command,
                                   result="error", reason=str(e), layer="Device connection")
                return Result(False, command, "Device connection", str(e), 503, "UNAVAILABLE", passed=passed)
            except ProtocolError as e:
                raise Blocked("Reply authentication", str(e), 502, "integrity_failure", "high") from e
            if not reply.ok:
                category, severity = device_failure(reply.code)
                raise Blocked(DEVICE_LAYER, REASONS.get(reply.code, reply.code), 409, category, severity)
        except Blocked as b:
            self._audit.record(b.category, source=self._source(), severity=b.severity, actor=actor, command=text,
                               result="rejected", reason=b.reason, layer=b.layer, version=version)
            if b.layer not in (DEVICE_LAYER, "Reply authentication"):
                self._alert()
            return Result(False, printable_command(text), b.layer, b.reason, b.status, "BLOCKED", passed=passed)
        passed.append(DEVICE_LAYER)
        if command != "STATUS":
            self._audit.record("command_accepted", source=self._source(), actor=actor, command=command, result="accepted",
                               layer=DEVICE_LAYER, version=version)
        return Result(True, command, DEVICE_LAYER, "acknowledged by the device", target=reply.target, passed=passed)

    def _alert(self) -> None:
        """Show a backend rejection on the red LED and buzzer, at most once a second."""
        now = time.monotonic()
        if now - self._last_alert < 1:
            return
        self._last_alert = now
        try:
            self._send("ALERT", None)
        except (DeviceUnavailable, ProtocolError):
            pass  # the rejection itself already stands


def printable_command(text: str) -> str:
    return text.encode("ascii", "backslashreplace").decode()[:64]
