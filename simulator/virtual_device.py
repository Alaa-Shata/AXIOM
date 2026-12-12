"""Virtual Arduino: behaves like firmware/lib/CyberGuard/src/CyberGuardCore.h.

Written from docs/PROTOCOL.md, independently of the backend client, so both sides of the
protocol are really exercised. tests/firmware/ checks it against the compiled firmware core.
"""

import hashlib
import hmac
import re
import time
from collections.abc import Callable

RX_SIZE = 80
MAX_ANGLE = 90
RAMP_S = 0.015
U32_MAX = 0xFFFFFFFF
NUMBER = re.compile(r"-?(0|[1-9][0-9]*)")
HEX32 = re.compile(r"[0-9a-f]{32}")
HEX64 = re.compile(r"[0-9a-f]{64}")


class Rejected(Exception):
    """Carries the protocol error code."""


class VirtualDevice:
    def __init__(self, version: int, clock: Callable[[], float] = time.monotonic):
        if version not in (1, 2, 3):
            raise ValueError("version must be 1, 2 or 3")
        self.version = version
        self._clock = clock
        # Survives reset(), like EEPROM.
        self._key: bytes | None = None
        self._boot = 0
        self._lock_latch = False
        self.calibration = (1000, 2000)
        self.reset()

    # ---- physical-side behaviour ----
    def reset(self) -> None:
        """Power cycle: RAM state is lost, EEPROM state stays."""
        self.target = 0
        self._ramp_from, self._ramp_at = 0, self._clock()
        self._session_key: bytes | None = None
        self._session_count = 0
        self._last_seq = 0
        self.locked = self.version == 3 and self._lock_latch
        if self._key:
            self._boot += 1

    @property
    def output(self) -> int:
        """Angle of the pulse being commanded right now, ramping towards the target."""
        steps = int((self._clock() - self._ramp_at) / RAMP_S + 1e-6)
        distance = self.target - self._ramp_from
        return self.target if steps >= abs(distance) else self._ramp_from + (steps if distance > 0 else -steps)

    def _set_target(self, angle: int) -> None:
        self._ramp_from, self._ramp_at = self.output, self._clock()
        self.target = angle

    # ---- serial side ----
    def receive(self, line: bytes) -> str | None:
        """Handle one line (without its newline) and return the reply line."""
        try:
            if len(line) > RX_SIZE - 1:
                raise Rejected("TOO_LONG")
            line = line.removesuffix(b"\r")
            if any(b < 0x20 or b > 0x7E for b in line):
                raise Rejected("MALFORMED")
            return self._dispatch(line.decode("ascii")) if line else None
        except Rejected as e:
            return f"ERR {e}"

    def _dispatch(self, text: str) -> str:
        if text == "HELLO":
            provisioned = self.version == 3 and self._key is not None
            dev = self._mac(self._key, "CG3|ID")[:8] if provisioned else "00000000"
            v = self.version
            return f"HELLO CG ver={v} fw={v}.0.0 proto=1 prov={int(provisioned)} dev={dev}"
        if self.version < 3:
            return self._execute(text)
        if text.startswith("A "):
            return self._signed(text[2:])
        if text.startswith("SES "):
            return self._open_session(text[4:])
        if text.startswith("KEY "):
            return self._provision(text[4:])
        raise Rejected("AUTH_REQUIRED")

    def _execute(self, text: str) -> str:
        cmd, has_arg, arg = text.partition(" ")
        with_arg = {"ANGLE"} | ({"CAL"} if self.version == 3 else set())
        known = with_arg | {"OPEN", "CLOSE", "STATUS", "ALERT"} | ({"LOCK", "UNLOCK"} if self.version >= 2 else set())
        if cmd not in known:
            raise Rejected("BAD_CMD")
        if (cmd in with_arg) != bool(has_arg):
            raise Rejected("BAD_ARG")
        if cmd == "CAL":
            self._calibrate(arg)
        elif cmd in ("OPEN", "CLOSE", "ANGLE"):
            angle = {"OPEN": MAX_ANGLE, "CLOSE": 0}.get(cmd)
            if angle is None:
                angle = self._number(arg)
                if not 0 <= angle <= MAX_ANGLE or arg[0] == "-":
                    raise Rejected("RANGE")
            if self.locked:
                raise Rejected("LOCKED")
            self._set_target(angle)
        elif cmd in ("LOCK", "UNLOCK"):
            self.locked = self._lock_latch = cmd == "LOCK"
            if self.locked:
                self._set_target(0)
        return f"OK {cmd} tgt={self.target} out={self.output} lock={int(self.locked)}"

    @staticmethod
    def _number(text: str) -> int:
        if not NUMBER.fullmatch(text):
            raise Rejected("BAD_ARG")
        return int(text)

    def _calibrate(self, arg: str) -> None:
        first, _, second = arg.partition(" ")
        us = self._number(first), self._number(second)
        if not all(500 <= v <= 2500 for v in us) or abs(us[0] - us[1]) < 200:
            raise Rejected("RANGE")
        self.calibration = us

    # ---- version 3 ----
    @staticmethod
    def _mac(key: bytes, text: str) -> str:
        return hmac.new(key, text.encode("ascii"), hashlib.sha256).hexdigest()

    def _provision(self, arg: str) -> str:
        if self._key:
            raise Rejected("ALREADY_PROVISIONED")
        if not HEX64.fullmatch(arg):
            raise Rejected("BAD_ARG")
        self._key, self._boot = bytes.fromhex(arg), 1
        return "OK KEY"

    def _open_session(self, nonce: str) -> str:
        if not self._key:
            raise Rejected("NOT_PROVISIONED")
        if not HEX32.fullmatch(nonce):
            raise Rejected("BAD_ARG")
        self._session_count += 1
        context = f"{nonce}|{self._boot}|{self._session_count}"
        self._session_key = bytes.fromhex(self._mac(self._key, f"CG3|K|{context}"))
        self._last_seq = 0
        return f"SES {self._boot} {self._session_count} {self._mac(self._key, f'CG3|D|{context}')[:32]}"

    def _signed(self, frame: str) -> str:
        m = re.fullmatch(r"(0|[1-9][0-9]{0,9}) (.+) ([0-9a-f]{32})", frame)
        if not m or int(m[1]) > U32_MAX:
            raise Rejected("MALFORMED")
        seq, cmd, tag = int(m[1]), m[2], m[3]
        if not self._session_key:
            raise Rejected("NO_SESSION")
        if not hmac.compare_digest(self._mac(self._session_key, f"CG3|C|{seq}|{cmd}")[:32], tag):
            raise Rejected("BAD_MAC")
        if seq <= self._last_seq:
            raise Rejected("REPLAY")
        self._last_seq = seq
        try:
            body = self._execute(cmd)
        except Rejected as e:
            body = f"ERR {e}"
        return f"R {seq} {body} {self._mac(self._session_key, f'CG3|R|{seq}|{body}')[:32]}"
