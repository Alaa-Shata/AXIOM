"""Host side of docs/PROTOCOL.md: handshake, V3 sessions, signing and reply verification."""

import hashlib
import hmac
import re
import secrets
import threading
from collections.abc import Callable
from dataclasses import dataclass

from .transport import Transport, TransportError

IDENTITY = re.compile(r"HELLO CG ver=([123]) fw=([0-9.]{1,12}) proto=1 prov=([01]) dev=([0-9a-f]{8})")
STATE = re.compile(r"OK ([A-Z]+) tgt=(\d{1,2}) out=(\d{1,2}) lock=([01])")
ERROR = re.compile(r"ERR ([A-Z_]{1,24})")


class ProtocolError(TransportError):
    """The device answered, but not in a way that can be trusted or understood."""


@dataclass(frozen=True)
class Identity:
    version: int
    firmware: str
    provisioned: bool
    device_id: str


@dataclass(frozen=True)
class Reply:
    ok: bool
    code: str  # "OK" or the protocol error code
    raw: str
    target: int | None = None
    output: int | None = None
    locked: bool | None = None


def _mac(key: bytes, text: str) -> bytes:
    return hmac.new(key, text.encode("ascii"), hashlib.sha256).digest()


def tag(key: bytes, text: str) -> str:
    return _mac(key, text)[:16].hex()


def parse_reply(raw: str) -> Reply:
    if m := STATE.fullmatch(raw):
        return Reply(True, "OK", raw, int(m[2]), int(m[3]), m[4] == "1")
    if m := ERROR.fullmatch(raw):
        return Reply(False, m[1], raw)
    raise ProtocolError("unrecognised reply from device")


class DeviceClient:
    """One device, one request at a time."""

    def __init__(self, transport: Transport, log: Callable[[str, str], None] = lambda direction, line: None):
        self.transport = transport
        self._log = log
        self.exclusive = threading.RLock()
        self._key: bytes | None = None
        self._session_key: bytes | None = None
        self._seq = 0
        self.identity = self._hello()

    # ---- raw access, also used by the attack centre ----
    def raw(self, line: bytes) -> str:
        with self.exclusive:
            shown = line[:120].decode("ascii", "backslashreplace")
            self._log("tx", "KEY [redacted]" if shown.startswith("KEY ") else shown)
            reply = self.transport.request(line)
            self._log("rx", reply)
            return reply

    def _hello(self) -> Identity:
        m = IDENTITY.fullmatch(self.raw(b"HELLO"))
        if not m:
            raise ProtocolError("not a CyberGuard device")
        return Identity(int(m[1]), m[2], m[3] == "1", m[4])

    # ---- version 3 ----
    def provision(self, key: bytes) -> None:
        with self.exclusive:
            reply = self.raw(b"KEY " + key.hex().encode())
            if reply != "OK KEY":
                raise ProtocolError(f"provisioning refused: {reply[:40]}")
            self.identity = self._hello()

    def open_session(self, key: bytes) -> None:
        with self.exclusive:
            self._session_key = None
            nonce = secrets.token_hex(16)
            raw = self.raw(f"SES {nonce}".encode())
            m = re.fullmatch(r"SES (\d{1,10}) (\d{1,10}) ([0-9a-f]{32})", raw)
            if not m:
                raise ProtocolError(f"session refused: {raw[:40]}")
            context = f"{nonce}|{m[1]}|{m[2]}"
            if not hmac.compare_digest(tag(key, f"CG3|D|{context}"), m[3]):
                raise ProtocolError("device failed authentication")
            self._key, self._session_key, self._seq = key, _mac(key, f"CG3|K|{context}"), 0

    def frame(self, command: str) -> bytes:
        """Encode the next command exactly as it goes on the wire."""
        if self.identity.version < 3:
            return command.encode("ascii")
        if not self._session_key:
            raise ProtocolError("no authenticated session")
        self._seq += 1
        body = f"{self._seq}|{command}"
        return f"A {self._seq} {command} {tag(self._session_key, f'CG3|C|{body}')}".encode("ascii")

    def decode(self, raw: str) -> Reply:
        """Parse a reply. In V3 only an authentic one can report success."""
        if self.identity.version < 3:
            return parse_reply(raw)
        if raw.startswith("ERR "):
            return parse_reply(raw)
        m = re.fullmatch(r"R (\d{1,10}) (.+) ([0-9a-f]{32})", raw)
        if not m or not self._session_key:
            raise ProtocolError("unauthenticated reply")
        if not hmac.compare_digest(tag(self._session_key, f"CG3|R|{m[1]}|{m[2]}"), m[3]) or int(m[1]) != self._seq:
            raise ProtocolError("reply failed authentication")
        return parse_reply(m[2])

    def command(self, command: str, guard: Callable[[], None] = lambda: None) -> Reply:
        """`guard` runs while the link is held, so nothing can slip in between it and the command."""
        with self.exclusive:
            guard()
            reply = self.decode(self.raw(self.frame(command)))
            # The device was reset: it refused without executing, so one fresh attempt is safe.
            if reply.code == "NO_SESSION" and self._key:
                self.open_session(self._key)
                reply = self.decode(self.raw(self.frame(command)))
            return reply

    def close(self) -> None:
        with self.exclusive:
            self.transport.close()
