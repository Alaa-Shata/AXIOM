"""Figures for the analytics page, computed from the audit log on request."""

import json
from collections import Counter
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from ..db import AuditEvent, SessionFactory
from .detection import OFFENCES

BUCKETS = 24


def summary(db: SessionFactory, hours: int) -> dict:
    start = datetime.now(UTC) - timedelta(hours=hours)
    width = timedelta(hours=hours) / BUCKETS
    timeline = [{"t": (start + width * i).isoformat(timespec="seconds"), "accepted": 0, "rejected": 0, "threats": 0, "login_failures": 0}
                for i in range(BUCKETS)]
    commands, severity, offences, logins = Counter(), Counter(), Counter(), Counter()
    attacks: dict[str, dict] = {}
    columns = (AuditEvent.ts, AuditEvent.category, AuditEvent.severity, AuditEvent.result, AuditEvent.detail)
    since = start.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    with db() as s:
        rows = s.execute(select(*columns).where(AuditEvent.ts >= since)).all()
    for ts, category, level, result, detail in rows:
        if category == "attack_test":  # controlled tests are counted apart from real activity
            if attack := json.loads(detail).get("attack"):
                entry = attacks.setdefault(attack, {"attack": attack, "blocked": 0, "got_through": 0})
                entry["got_through" if result == "accepted" else "blocked"] += 1
            continue
        slot = timeline[min(BUCKETS - 1, max(0, int((datetime.fromisoformat(ts) - start) / width)))]
        severity[level] += 1
        if category in OFFENCES:
            offences[category] += 1
            slot["threats"] += 1
        if category == "command_accepted":
            commands["accepted"] += 1
            slot["accepted"] += 1
        elif category in ("command_rejected", "access_denied", "integrity_failure", "replay"):
            commands["rejected"] += 1
            slot["rejected"] += 1
        elif category == "login_success":
            logins["success"] += 1
        elif category in ("login_failed", "login_blocked"):
            logins["failed" if category == "login_failed" else "blocked"] += 1
            slot["login_failures"] += 1
    return {
        "hours": hours, "events": len(rows), "timeline": timeline,
        "commands": {k: commands[k] for k in ("accepted", "rejected")},
        "logins": {k: logins[k] for k in ("success", "failed", "blocked")},
        "severity": {k: severity[k] for k in ("info", "low", "medium", "high", "critical")},
        "offences": [{"category": k, "label": OFFENCES[k], "count": n} for k, n in offences.most_common()],
        "attacks": sorted(attacks.values(), key=lambda a: a["attack"]),
    }
