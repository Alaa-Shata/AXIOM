"""Emergency lockdown: close the valve, refuse control, require an administrator to recover.

Closing is the safe state assumed for this prototype only. A real process may need a valve open.
"""

import threading
from collections.abc import Callable

from ..db import SettingsStore, now_iso
from ..devices.client import ProtocolError
from ..devices.manager import DeviceManager, DeviceUnavailable
from .audit import AuditLog

OPEN_STATE = {"active": False, "reason": "", "actor": "", "since": None, "device_confirmed": False}


class Lockdown:
    def __init__(self, store: SettingsStore, devices: DeviceManager, audit: AuditLog, publish: Callable[[str, dict], None]):
        self._store, self._devices, self._audit, self._publish = store, devices, audit, publish
        self._lock = threading.Lock()  # guards the flag only; never held while talking to a device
        self.state: dict = store.get("lockdown", OPEN_STATE)
        devices.on_connected = self._sync_device

    @property
    def active(self) -> bool:
        return self.state["active"]

    def _set(self, state: dict) -> None:
        self.state = state
        self._store.set("lockdown", state)

    def _close_device(self) -> bool:
        """V2 and V3 latch the lockdown themselves; V1 can only be told to close."""
        try:
            return self._devices.command("LOCK" if self._devices.version >= 2 else "CLOSE", requested=0).ok
        except (DeviceUnavailable, ProtocolError):
            return False

    def _confirm(self) -> bool:
        confirmed = self._close_device()
        with self._lock:
            if self.active:
                self._set(self.state | {"device_confirmed": confirmed})
        self._publish("state", {})
        return confirmed

    def engage(self, actor: str, reason: str) -> None:
        with self._lock:
            if self.active:
                return
            # Refuse new commands first, then move the valve.
            self._set({"active": True, "reason": reason, "actor": actor, "since": now_iso(), "device_confirmed": False})
        confirmed = self._confirm()
        self._audit.record("lockdown", source=self._devices.mode, severity="critical", actor=actor, command="engage lockdown",
                           result="ok" if confirmed else "error", layer="Emergency lockdown",
                           reason=reason if confirmed else f"{reason}; the device did not confirm closing")

    def release(self, actor: str) -> None:
        """Raises DeviceUnavailable or ProtocolError when the device cannot confirm; lockdown then stays on."""
        if not self.active:
            return
        if self._devices.version >= 2 and not self._devices.command("UNLOCK").ok:
            raise DeviceUnavailable("The device refused to unlock.")
        with self._lock:
            self._set(OPEN_STATE)
        self._audit.record("lockdown", source=self._devices.mode, severity="high", actor=actor, command="release lockdown",
                           layer="Emergency lockdown")
        self._publish("state", {})

    def _sync_device(self) -> None:
        """After connecting, whichever side is locked wins."""
        if self.active:
            self._confirm()
        elif self._devices.reply and self._devices.reply.locked:
            with self._lock:
                self._set({"active": True, "reason": "the device was already in lockdown when it connected",
                           "actor": "device", "since": now_iso(), "device_confirmed": True})
            self._audit.record("lockdown", source=self._devices.mode, severity="high", actor="device",
                               command="engage lockdown", reason=self.state["reason"], layer="Emergency lockdown")
