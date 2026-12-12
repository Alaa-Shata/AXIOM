"""Owns the one active device. Live and simulation never stand in for each other."""

import hashlib
import hmac
import json
import os
import secrets
import threading
from collections import deque
from collections.abc import Callable
from pathlib import Path

from ..db import now_iso
from ..services.audit import AuditLog
from .client import DeviceClient, ProtocolError, Reply
from .transport import SerialTransport, Transport, TransportError, VirtualTransport

POLL_S = 3.0


class DeviceUnavailable(Exception):
    pass


class ConnectRefused(Exception):
    """A policy decision, not a technical failure: never retried automatically."""

    def __init__(self, message: str, code: str):
        super().__init__(message)
        self.code = code


class KeyStore:
    def __init__(self, path: Path):
        self._path = path

    def _load(self) -> dict[str, str]:
        return json.loads(self._path.read_text("ascii")) if self._path.exists() else {}

    def get(self, device_id: str) -> bytes | None:
        key = self._load().get(device_id)
        return bytes.fromhex(key) if key else None

    def create(self) -> bytes:
        """Generate and store a key before the device gets it, so it cannot be lost in between."""
        key = secrets.token_bytes(32)
        device_id = hmac.new(key, b"CG3|ID", hashlib.sha256).hexdigest()[:8]
        temporary = self._path.with_suffix(".tmp")
        temporary.write_text(json.dumps(self._load() | {device_id: key.hex()}), "ascii")
        os.replace(temporary, self._path)
        return key

    def any(self) -> bool:
        return bool(self._load())


class DeviceManager:
    def __init__(self, audit: AuditLog, keys: KeyStore, publish: Callable[[str, dict], None],
                 open_serial: Callable[[str], Transport] = SerialTransport):
        self._audit, self._keys, self._publish, self._open_serial = audit, keys, publish, open_serial
        self._switch = threading.RLock()  # held while the active device changes
        self._stop = threading.Event()
        self.client: DeviceClient | None = None
        self.mode = "simulation"
        self.status = "disconnected"
        self.error = ""
        self.port: str | None = None
        self.version = 1
        self.demo_profile = False
        self.requested: int | None = None
        self.reply: Reply | None = None
        self.reply_at: str | None = None
        self.serial_log: deque[dict] = deque(maxlen=500)
        self.on_connected: Callable[[], None] = lambda: None
        threading.Thread(target=self._watch, daemon=True, name="device-watch").start()

    # ---- state ----
    def state(self) -> dict:
        r, identity = self.reply, self.client.identity if self.client else None
        return {
            "mode": self.mode, "status": self.status, "error": self.error, "port": self.port, "version": self.version,
            "demo_profile": self.demo_profile,
            "firmware": identity.firmware if identity else None, "device_id": identity.device_id if identity else None,
            "requested": self.requested,
            "acknowledged": r.target if r else None, "output": r.output if r else None,
            "device_locked": r.locked if r else None, "acknowledged_at": self.reply_at,
            "measured": None,  # the hardware has no position sensor
        }

    def _changed(self) -> None:
        self._publish("state", {})

    def _log(self, direction: str, line: str) -> None:
        entry = {"ts": now_iso(), "dir": direction, "line": line, "source": self.mode}
        self.serial_log.append(entry)
        self._publish("serial", entry)

    # ---- connecting ----
    def _drop(self) -> None:
        if self.client:
            self.client.close()
        self.client = self.reply = self.reply_at = self.requested = None
        self.status, self.error = "disconnected", ""

    def use_simulation(self, version: int) -> None:
        with self._switch:
            self._drop()
            self.mode, self.port, self.version, self.demo_profile = "simulation", None, version, False
            client = DeviceClient(VirtualTransport(version), self._log)
            if version == 3:
                key = secrets.token_bytes(32)
                client.provision(key)
                client.open_session(key)
            self._activate(client)

    def connect_live(self, port: str, *, allow_demo: bool = False, provision: bool = False) -> None:
        with self._switch:
            self._drop()
            self.mode, self.port, self.demo_profile = "live", port, False
            self._connect(allow_demo, provision, None)

    def _connect(self, allow_demo: bool, provision: bool, expect: tuple[int, str] | None) -> None:
        self.status = "connecting"
        self._changed()
        transport = client = None
        try:
            transport = self._open_serial(self.port)
            client = DeviceClient(transport, self._log)
            identity = client.identity
            if expect and (identity.version, identity.device_id) != expect:
                self._audit.record("downgrade" if identity.version < expect[0] else "device", severity="critical", source="live",
                                   result="rejected", layer="Device identity", reason="a different device answered after reconnecting")
                raise ConnectRefused("A different device answered on this port. Connect again to accept it.", "identity_changed")
            if identity.version < 3 and not allow_demo:
                if self._keys.any():
                    self._audit.record("downgrade", severity="critical", source="live", result="rejected", layer="Version policy",
                                       reason=f"firmware V{identity.version} offered where V3 is already in use")
                raise ConnectRefused(f"This board runs V{identity.version} firmware. Protected live mode needs V3; "
                                     "use the demonstration profile to connect anyway.", "needs_demo_profile")
            if identity.version == 3:
                key = self._keys.get(identity.device_id) if identity.provisioned else None
                if not identity.provisioned:
                    if not provision:
                        raise ConnectRefused("This board has no device key yet. Provision it to continue.", "needs_provisioning")
                    key = self._keys.create()
                    client.provision(key)
                    self._audit.record("device", source="live", severity="medium", command="provision device key",
                                       device=client.identity.device_id)
                if not key:
                    raise ConnectRefused("This board holds a key CyberGuard does not know. Erase it with the EEPROM reset "
                                         "sketch, then provision it again.", "unknown_key")
                client.open_session(key)
            self.version, self.demo_profile = identity.version, identity.version < 3
            self._activate(client)
        except (TransportError, ConnectRefused) as e:
            if transport:
                transport.close()
            self.status, self.error = "error", str(e)
            self._changed()
            raise

    def _activate(self, client: DeviceClient) -> None:
        self._store(client.command("STATUS"))
        self.client, self.status, self.error = client, "connected", ""
        i = client.identity
        self._audit.record("device", source=self.mode, command="connect", reason=f"firmware {i.firmware}",
                           port=self.port, device=i.device_id)
        self.on_connected()
        self._changed()

    def disconnect(self) -> None:
        with self._switch:
            self._drop()
            self.demo_profile = False
            self._audit.record("device", source=self.mode, command="disconnect")
            self._changed()

    # ---- commands ----
    def _store(self, reply: Reply) -> None:
        if reply.target is not None:
            self.reply, self.reply_at = reply, now_iso()

    def command(self, command: str, requested: int | None = None, guard: Callable[[], None] = lambda: None) -> Reply:
        client = self.client
        if not client or self.status != "connected":
            raise DeviceUnavailable("No device is connected.")
        if requested is not None:
            self.requested = requested
        try:
            reply = client.command(command, guard)
        except ProtocolError:
            raise  # the device is still there, but this answer cannot be trusted
        except TransportError as e:
            self._lost(client, str(e))
            raise DeviceUnavailable(f"The device stopped answering ({e}).") from e
        self._store(reply)
        word = command.split(" ")[0]
        if word != "STATUS":
            self._publish("device", {"kind": "lockdown" if word == "LOCK" and reply.ok else "alert" if word == "ALERT"
                                     else "accepted" if reply.ok else "rejected",
                                     "command": command, "code": reply.code, "target": reply.target, "source": self.mode})
        self._changed()
        return reply

    def _lost(self, client: DeviceClient, reason: str) -> None:
        with self._switch:
            if self.client is not client or self.status != "connected":
                return
            client.close()
            # self.client stays, only as the identity to expect when reconnecting.
            self.status, self.error = "lost", reason
            self.reply = self.reply_at = None
            self._audit.record("device", source=self.mode, severity="medium", command="connection lost", result="error", reason=reason)
            self._changed()

    # ---- supervision ----
    def _watch(self) -> None:
        while not self._stop.wait(POLL_S):
            try:
                self.supervise()
            except Exception as e:  # the watchdog has to outlive any single failure
                self._log("sys", f"watchdog: {type(e).__name__}")

    def supervise(self) -> None:
        """Poll a live device, and recover a lost one. Simulation needs neither."""
        if self.mode != "live":
            return
        if self.status == "connected":
            try:
                self.command("STATUS")
            except (DeviceUnavailable, ProtocolError):
                pass
        elif self.status == "lost" and self._switch.acquire(blocking=False):
            try:
                if self.status != "lost" or not self.client:
                    return
                old = self.client.identity
                try:
                    self._connect(self.demo_profile, False, (old.version, old.device_id))
                except TransportError:
                    self.status = "lost"
                    self._changed()
                except ConnectRefused:
                    self.client = None
            finally:
                self._switch.release()

    def close(self) -> None:
        self._stop.set()
        with self._switch:
            self._drop()
