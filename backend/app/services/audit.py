"""Tamper-evident audit log.

Each event's hash is an HMAC over the previous hash and the event itself, so editing, removing
or reordering rows breaks the chain. The newest id and hash are also kept, authenticated, in a
separate file so that cutting rows off the end is noticed too. Someone who can read the key in
the data directory can forge the log; see docs/THREAT_MODEL.md.
"""

import hashlib
import hmac
import json
import os
import threading
from collections.abc import Callable
from pathlib import Path

from sqlalchemy import func, or_, select

from ..db import AuditEvent, SessionFactory, now_iso

SEVERITIES = ("info", "low", "medium", "high", "critical")
FIELDS = ("ts", "source", "category", "severity", "actor", "command", "result", "reason", "layer", "detail")
GENESIS = "0" * 64


def printable(text: str, limit: int) -> str:
    """Untrusted text is stored visibly escaped and bounded."""
    return text.encode("ascii", "backslashreplace").decode().replace("\n", "\\n").replace("\r", "\\r")[:limit]


class AuditLog:
    def __init__(self, db: SessionFactory, key: bytes, head_file: Path | None = None):
        self._db, self._key, self._head_file = db, key, head_file
        self._lock = threading.Lock()
        self.listeners: list[Callable[[dict], None]] = []

    def _digest(self, previous: str, row: AuditEvent) -> str:
        body = json.dumps([previous, *(getattr(row, f) for f in FIELDS)], separators=(",", ":"))
        return hmac.new(self._key, body.encode(), hashlib.sha256).hexdigest()

    def _head_line(self, row_id: int, digest: str) -> str:
        mac = hmac.new(self._key, f"head|{row_id}|{digest}".encode(), hashlib.sha256).hexdigest()
        return f"{row_id} {digest} {mac}"

    def record(self, category: str, *, severity: str = "info", source: str = "system", actor: str = "system",
               command: str = "", result: str = "ok", reason: str = "", layer: str = "", **detail) -> dict:
        row = AuditEvent(
            ts="", source=source, category=category, severity=severity, actor=printable(actor, 64),
            command=printable(command, 120), result=result, reason=printable(reason, 200), layer=layer,
            detail=json.dumps(detail, sort_keys=True),
        )
        with self._lock:
            row.ts = now_iso()
            with self._db.begin() as s:
                previous = s.scalar(select(AuditEvent.hash).order_by(AuditEvent.id.desc()).limit(1)) or GENESIS
                row.hash = self._digest(previous, row)
                s.add(row)
                s.flush()
            if self._head_file:
                temporary = self._head_file.with_suffix(".tmp")
                temporary.write_text(self._head_line(row.id, row.hash), "ascii")
                os.replace(temporary, self._head_file)
        event = as_dict(row)
        for listener in self.listeners:
            listener(event)
        return event

    def verify(self) -> dict:
        with self._lock, self._db() as s:
            previous, count, last_id = GENESIS, 0, 0
            for row in s.scalars(select(AuditEvent).order_by(AuditEvent.id)).yield_per(500):
                if not hmac.compare_digest(self._digest(previous, row), row.hash):
                    return {"intact": False, "checked": count, "broken_at": row.id,
                            "message": f"Event {row.id} was changed, or an event before it was removed."}
                previous, count, last_id = row.hash, count + 1, row.id
            if self._head_file and (count or self._head_file.exists()):
                try:
                    stored = self._head_file.read_text("ascii")
                except (OSError, UnicodeDecodeError):
                    stored = ""
                if not hmac.compare_digest(stored, self._head_line(last_id, previous)):
                    return {"intact": False, "checked": count, "broken_at": last_id,
                            "message": "The newest events do not match the stored log head."}
        return {"intact": True, "checked": count, "broken_at": None, "message": f"All {count} events verified."}

    def query(self, *, search: str = "", category: str = "", severity: str = "", source: str = "",
              result: str = "", actor: str = "", before: int | None = None, limit: int | None = 100) -> list[dict]:
        q = select(AuditEvent).order_by(AuditEvent.id.desc())
        for column, value in ((AuditEvent.category, category), (AuditEvent.severity, severity),
                              (AuditEvent.source, source), (AuditEvent.result, result), (AuditEvent.actor, actor)):
            if value:
                q = q.where(column == value)
        if search:
            q = q.where(or_(*(c.contains(search, autoescape=True) for c in
                              (AuditEvent.actor, AuditEvent.command, AuditEvent.reason, AuditEvent.layer, AuditEvent.category))))
        if before:
            q = q.where(AuditEvent.id < before)
        if limit:
            q = q.limit(limit)
        with self._db() as s:
            return [as_dict(r) for r in s.scalars(q)]

    def categories(self) -> list[str]:
        with self._db() as s:
            return list(s.scalars(select(AuditEvent.category).group_by(AuditEvent.category).order_by(func.min(AuditEvent.id))))


def as_dict(row: AuditEvent) -> dict:
    return {"id": row.id, **{f: getattr(row, f) for f in FIELDS}, "detail": json.loads(row.detail), "hash": row.hash}
