"""Rule-based threat detection over the audit event stream."""

import threading
import time
from collections import deque
from collections.abc import Callable

OFFENCES = {
    "login_failed": "failed logins",
    "login_blocked": "logins to a locked account",
    "access_denied": "access violations",
    "command_rejected": "rejected commands",
    "integrity_failure": "integrity failures",
    "replay": "replayed commands",
    "downgrade": "security downgrade attempts",
}
WEIGHT = {"info": 0, "low": 1, "medium": 3, "high": 8, "critical": 20}
LEVEL_WINDOW_S = 300

DEFAULT_RULES: dict[str, dict] = {
    "brute_force": {"title": "Repeated login failures", "categories": ["login_failed", "login_blocked"],
                    "threshold": 5, "window_s": 60, "severity": "high", "lockdown": False, "enabled": True},
    "suspicious_commands": {"title": "Burst of rejected commands", "categories": ["command_rejected"],
                            "threshold": 5, "window_s": 60, "severity": "medium", "lockdown": False, "enabled": True},
    "privilege_abuse": {"title": "Repeated access violations", "categories": ["access_denied"],
                        "threshold": 3, "window_s": 60, "severity": "high", "lockdown": False, "enabled": True},
    "wire_attack": {"title": "Command tampering or replay on the serial link", "categories": ["integrity_failure", "replay"],
                    "threshold": 2, "window_s": 60, "severity": "critical", "lockdown": True, "enabled": True},
    "downgrade": {"title": "Security downgrade attempt", "categories": ["downgrade"],
                  "threshold": 1, "window_s": 60, "severity": "critical", "lockdown": False, "enabled": True},
    # Counts different kinds of offence rather than events.
    "correlated": {"title": "Several attack types in a short time", "categories": list(OFFENCES), "distinct": True,
                   "threshold": 3, "window_s": 120, "severity": "critical", "lockdown": True, "enabled": True},
}
EDITABLE = ("threshold", "window_s", "lockdown", "enabled")


class Detector:
    def __init__(self, overrides: Callable[[], dict], on_alert: Callable[[dict], None],
                 clock: Callable[[], float] = time.monotonic):
        self._overrides, self._on_alert, self._clock = overrides, on_alert, clock
        self._lock = threading.Lock()
        self._recent: deque[tuple[float, str, str, int]] = deque(maxlen=2000)  # time, category, actor, weight
        self._fired: dict[str, float] = {}

    def rules(self) -> dict[str, dict]:
        saved = self._overrides()
        return {name: rule | saved.get(name, {}) for name, rule in DEFAULT_RULES.items()}

    def observe(self, event: dict) -> None:
        if event["category"] not in OFFENCES:
            return
        rules, alerts = self.rules(), []
        with self._lock:
            now = self._clock()
            self._recent.append((now, event["category"], event["actor"], WEIGHT[event["severity"]]))
            for name, rule in rules.items():
                if not rule["enabled"] or event["category"] not in rule["categories"]:
                    continue
                # After an alert a rule starts counting afresh.
                since = max(now - rule["window_s"], self._fired.get(name, float("-inf")))
                hits = [r for r in self._recent if r[0] > since and r[1] in rule["categories"]]
                kinds = {r[1] for r in hits}
                if (len(kinds) if rule.get("distinct") else len(hits)) < rule["threshold"]:
                    continue
                self._fired[name] = now
                actors = ", ".join(sorted({r[2] for r in hits}))
                what = ", ".join(sorted(OFFENCES[k] for k in kinds))
                alerts.append({"rule": name, "severity": rule["severity"], "title": rule["title"],
                               "detail": f"{len(hits)} events ({what}) within {rule['window_s']} s from {actors}"[:300],
                               "lockdown": rule["lockdown"]})
        for alert in alerts:
            self._on_alert(alert)

    def threat(self, locked: bool) -> dict:
        with self._lock:
            since = self._clock() - LEVEL_WINDOW_S
            score = sum(r[3] for r in self._recent if r[0] > since)
        level = ("critical" if locked or score >= 40 else "high" if score >= 20 else "elevated" if score >= 6 else "normal")
        return {"level": level, "score": score, "window_s": LEVEL_WINDOW_S}
