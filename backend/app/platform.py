"""Builds the services and wires them together."""

from collections.abc import Callable

from sqlalchemy import select

from .config import Config, load_or_create_secret
from .db import Alert, SettingsStore, open_database
from .devices.manager import DeviceManager, KeyStore
from .devices.transport import SerialTransport
from .security.rbac import Principal
from .services.attacks import AttackLab
from .services.audit import AuditLog
from .services.auth import AuthError, AuthService
from .services.control import Blocked, ControlService
from .services.detection import EDITABLE, Detector
from .services.lockdown import Lockdown


class Platform:
    def __init__(self, config: Config, publish: Callable[[str, dict], None], open_serial=SerialTransport):
        config.prepare()
        self._publish = publish
        self.db = open_database(config.data_dir / "cyberguard.sqlite3")
        self.store = SettingsStore(self.db)
        self.audit = AuditLog(self.db, load_or_create_secret(config.data_dir / "audit.key"), config.data_dir / "audit.head")
        self.auth = AuthService(self.db, self.audit)
        self.devices = DeviceManager(self.audit, KeyStore(config.data_dir / "device_keys.json"), publish, open_serial)
        self.lockdown = Lockdown(self.store, self.devices, self.audit, publish)
        self.detector = Detector(lambda: self.store.get("rules", {}), self._on_alert)
        self.control = ControlService(
            self._send, lambda: self.devices.version, self.audit, lambda: self.devices.mode,
            locked=lambda: self.lockdown.active,
            # V1 has no access control, but the physical valve is never left open to anonymous callers.
            login_required=lambda: self.devices.mode == "live",
            operator_max=lambda: self.store.get("operator_max", 90),
        )
        self.attacks = AttackLab(self.devices, lambda: self.lockdown.active, self.audit, self.detector.rules)
        self.audit.listeners += [lambda e: publish("event", e), self._detect]
        self.devices.use_simulation(self.store.get("version", 3))

    def _send(self, command: str, angle: int | None):
        def guard():
            if angle is not None and self.lockdown.active:
                raise Blocked("Emergency lockdown", "emergency lockdown is active", 423, severity="medium")
        return self.devices.command(command, angle, guard)

    def _detect(self, event: dict) -> None:
        # Controlled tests are judged by their own detector and must not lock the real system.
        if event["source"] not in ("sandbox", "live-test"):
            self.detector.observe(event)

    def _on_alert(self, alert: dict) -> None:
        row = Alert(**{k: alert[k] for k in ("rule", "severity", "title", "detail")})
        with self.db.begin() as s:
            s.add(row)
        self._publish("alert", alert_dict(row))
        if alert["lockdown"]:
            self.lockdown.engage("threat detection", alert["title"])

    # ---- security settings ----
    def set_version(self, who: Principal, version: int, password: str | None) -> None:
        if self.devices.mode == "live":
            raise AuthError(409, "In live mode the version is decided by the firmware on the board.")
        current = self.devices.version
        if version < current:
            # Lowering protection needs the password again, and is always visible in the log.
            self.auth.confirm_password(who, password or "", "lower security version")
        self.devices.use_simulation(version)
        self.store.set("version", version)
        self.audit.record("config", severity="high" if version < current else "info", source="simulation", actor=who.username,
                          command=f"security version V{current} to V{version}")

    def update_rules(self, who: Principal, changes: dict[str, dict]) -> None:
        if unknown := set(changes) - set(self.detector.rules()):
            raise AuthError(422, f"Unknown rule: {sorted(unknown)[0]}")
        saved = self.store.get("rules", {})
        for name, change in changes.items():
            saved[name] = saved.get(name, {}) | {k: v for k, v in change.items() if k in EDITABLE and v is not None}
        self.store.set("rules", saved)
        self.audit.record("config", severity="medium", actor=who.username, command="change detection rules", reason=", ".join(changes))

    def alerts(self, limit: int = 100) -> list[dict]:
        with self.db() as s:
            return [alert_dict(a) for a in s.scalars(select(Alert).order_by(Alert.id.desc()).limit(limit))]

    def acknowledge(self, who: Principal, alert_id: int) -> dict:
        with self.db.begin() as s:
            alert = s.get(Alert, alert_id)
            if not alert:
                raise AuthError(404, "That alert no longer exists.")
            alert.acknowledged_by = alert.acknowledged_by or who.username
            result = alert_dict(alert)
        self._publish("alert", result)
        return result

    def snapshot(self) -> dict:
        return {"device": self.devices.state(), "lockdown": self.lockdown.state,
                "threat": self.detector.threat(self.lockdown.active), "operator_max": self.store.get("operator_max", 90)}

    def close(self) -> None:
        self.devices.close()


def alert_dict(a: Alert) -> dict:
    return {k: getattr(a, k) for k in ("id", "ts", "rule", "severity", "title", "detail", "acknowledged_by")}
