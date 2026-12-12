"""Accounts, sessions and brute-force protection."""

import hashlib
import math
import re
import secrets
import threading
import time
import uuid
from collections.abc import Callable

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from sqlalchemy import delete, func, select

from ..db import LoginSession, LoginThrottle, SessionFactory, User, now_iso
from ..security.rbac import PERMISSIONS, Principal
from .audit import AuditLog

MAX_FAILURES = 5
LOCKOUT_S = 60
FAILURE_MEMORY_S = 15 * 60
IDLE_S = 30 * 60
ABSOLUTE_S = 12 * 3600
USERNAME = re.compile(r"[a-z0-9][a-z0-9._-]{2,31}")

hasher = PasswordHasher()  # Argon2id with the library's RFC 9106 defaults
_DUMMY_HASH = hasher.hash(secrets.token_hex(16))


class AuthError(Exception):
    def __init__(self, status: int, message: str, retry_after: int = 0):
        super().__init__(message)
        self.status, self.message, self.retry_after = status, message, retry_after


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _matches(password_hash: str, password: str) -> bool:
    try:
        return hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def check_password_policy(username: str, password: str) -> None:
    if not 10 <= len(password) <= 128:
        raise AuthError(422, "Use a password of 10 to 128 characters.")
    if username in password.lower() or len(set(password)) < 5:
        raise AuthError(422, "Choose a less predictable password.")


class AuthService:
    def __init__(self, db: SessionFactory, audit: AuditLog, source: str = "system", clock: Callable[[], float] = time.time):
        self._db, self._audit, self._source, self._clock = db, audit, source, clock
        # Checking and counting must be one step, or parallel guesses would slip past the limit.
        self._login_lock = threading.Lock()
        self._admin_lock = threading.Lock()

    # ---- login ----
    def _verify(self, username: str, password: str, purpose: str) -> User:
        """Password check with throttling. Unknown names behave exactly like known ones."""
        username = username.strip().lower()
        with self._login_lock:
            now = self._clock()
            with self._db() as s:
                user = s.scalar(select(User).where(User.username == username))
                throttle = s.get(LoginThrottle, _sha(username))
            # A mistyped login can put a password in the name field, so unknown names are not logged.
            actor = user.username if user else "(unknown user)"
            if throttle and throttle.locked_until > now:
                wait = math.ceil(throttle.locked_until - now)
                self._audit.record("login_blocked", severity="medium", source=self._source, actor=actor, command=purpose,
                                   result="rejected", reason="account temporarily locked", layer="Brute-force protection")
                raise AuthError(429, f"Too many failed attempts. Try again in {wait} s.", wait)
            correct = _matches(user.password_hash if user else _DUMMY_HASH, password[:256])
            if user and user.active and correct:
                with self._db.begin() as s:
                    s.execute(delete(LoginThrottle).where(LoginThrottle.name_hash == _sha(username)))
                return user
            recent = throttle and now - throttle.last_failure < FAILURE_MEMORY_S and not throttle.locked_until
            failures = (throttle.failures if recent else 0) + 1
            locked = failures >= MAX_FAILURES
            with self._db.begin() as s:
                s.execute(delete(LoginThrottle).where(LoginThrottle.last_failure < now - FAILURE_MEMORY_S))
                s.merge(LoginThrottle(name_hash=_sha(username), failures=failures, last_failure=now,
                                      locked_until=now + LOCKOUT_S if locked else 0))
            self._audit.record("login_failed", severity="high" if locked else "low", source=self._source, actor=actor,
                               command=purpose, result="rejected", layer="Authentication",
                               reason=f"wrong credentials, account locked for {LOCKOUT_S} s" if locked else "wrong credentials")
            raise AuthError(401, "Wrong username or password.")

    def login(self, username: str, password: str, client: str = "") -> tuple[str, Principal]:
        user = self._verify(username, password, "login")
        token, now = secrets.token_urlsafe(32), self._clock()
        session = LoginSession(id=uuid.uuid4().hex, token_hash=_sha(token), user_id=user.id, created=now,
                               last_seen=now, client=client[:120])
        with self._db.begin() as s:
            s.execute(delete(LoginSession).where((LoginSession.last_seen < now - IDLE_S) | (LoginSession.created < now - ABSOLUTE_S)))
            s.get(User, user.id).last_login = now_iso()
            s.add(session)
        self._audit.record("login_success", source=self._source, actor=user.username, command="login", layer="Authentication")
        return token, Principal(user.id, user.username, user.role, session.id)

    def confirm_password(self, principal: Principal, password: str, purpose: str) -> None:
        """Step-up check before a sensitive action."""
        try:
            self._verify(principal.username, password, purpose)
        except AuthError as e:
            # 401 means "log in again" to the browser; the session itself is still fine here.
            raise AuthError(403 if e.status == 401 else e.status, "Password not accepted." if e.status == 401 else e.message, e.retry_after) from e

    def resolve(self, token: str | None, touch: bool = True) -> Principal | None:
        if not token:
            return None
        now = self._clock()
        with self._db.begin() as s:
            row = s.execute(select(LoginSession, User).join(User).where(LoginSession.token_hash == _sha(token))).first()
            if not row:
                return None
            session, user = row
            if not user.active or now - session.last_seen > IDLE_S or now - session.created > ABSOLUTE_S:
                s.delete(session)
                return None
            if touch and now - session.last_seen > 30:
                session.last_seen = now
            return Principal(user.id, user.username, user.role, session.id)

    def logout(self, principal: Principal) -> None:
        self.revoke_session(principal, principal.session_id, own=True)

    # ---- sessions ----
    def sessions(self) -> list[dict]:
        now = self._clock()
        with self._db() as s:
            rows = s.execute(select(LoginSession, User.username).join(User).order_by(LoginSession.last_seen.desc()))
            return [{"id": x.id, "username": name, "created": x.created, "last_seen": x.last_seen, "client": x.client}
                    for x, name in rows if now - x.last_seen <= IDLE_S and now - x.created <= ABSOLUTE_S]

    def revoke_session(self, actor: Principal, session_id: str, own: bool = False) -> None:
        with self._db.begin() as s:
            if not s.execute(delete(LoginSession).where(LoginSession.id == session_id)).rowcount and not own:
                raise AuthError(404, "That session has already ended.")
        self._audit.record("logout" if own else "user_admin", source=self._source, actor=actor.username,
                           command="logout" if own else "end session", session=session_id)

    # ---- accounts ----
    def has_users(self) -> bool:
        with self._db() as s:
            return bool(s.scalar(select(func.count(User.id))))

    def create_first_admin(self, username: str, password: str) -> None:
        with self._admin_lock:
            if self.has_users():
                raise AuthError(409, "CyberGuard is already set up.")
            self._create(username, password, "admin", "first-run setup")

    def create_user(self, actor: Principal, username: str, password: str, role: str) -> dict:
        with self._admin_lock:
            return self._create(username, password, role, actor.username)

    def _create(self, username: str, password: str, role: str, actor: str) -> dict:
        username = username.strip().lower()
        if not USERNAME.fullmatch(username):
            raise AuthError(422, "Use 3 to 32 letters, digits, dots, dashes or underscores for the username.")
        if role not in PERMISSIONS:
            raise AuthError(422, "Unknown role.")
        check_password_policy(username, password)
        user = User(username=username, password_hash=hasher.hash(password), role=role, active=True)
        with self._db.begin() as s:
            if s.scalar(select(User.id).where(User.username == username)):
                raise AuthError(409, "That username is taken.")
            s.add(user)
        self._audit.record("user_admin", source=self._source, actor=actor, command=f"create user {username}", role=role)
        return _user_dict(user)

    def users(self) -> list[dict]:
        now = self._clock()
        with self._db() as s:
            locked = {t.name_hash for t in s.scalars(select(LoginThrottle).where(LoginThrottle.locked_until > now))}
            return [_user_dict(u) | {"locked": _sha(u.username) in locked} for u in s.scalars(select(User).order_by(User.username))]

    def update_user(self, actor: Principal, user_id: int, role: str | None, active: bool | None, password: str | None) -> dict:
        if role is not None and role not in PERMISSIONS:
            raise AuthError(422, "Unknown role.")
        with self._admin_lock, self._db.begin() as s:
            user = s.get(User, user_id)
            if not user:
                raise AuthError(404, "That user no longer exists.")
            loses_admin = user.role == "admin" and user.active and (active is False or role not in (None, "admin"))
            if loses_admin and s.scalar(select(func.count(User.id)).where(User.role == "admin", User.active)) == 1:
                raise AuthError(409, "This is the only active administrator.")
            changes = []
            if role is not None and role != user.role:
                changes.append(f"role {user.role} to {role}")
                user.role = role
            if active is not None and active != user.active:
                changes.append("enabled" if active else "disabled")
                user.active = active
            if password is not None:
                check_password_policy(user.username, password)
                changes.append("password reset")
                user.password_hash = hasher.hash(password)
                s.execute(delete(LoginThrottle).where(LoginThrottle.name_hash == _sha(user.username)))
            # Old sessions must not outlive a password reset or a disabled account.
            if password is not None or active is False:
                s.execute(delete(LoginSession).where(LoginSession.user_id == user.id, LoginSession.id != actor.session_id))
            result = _user_dict(user)
        if changes:
            self._audit.record("user_admin", source=self._source, severity="low", actor=actor.username,
                               command=f"update user {result['username']}", reason=", ".join(changes))
        return result

    def change_own_password(self, principal: Principal, current: str, new: str) -> None:
        self.confirm_password(principal, current, "change password")
        check_password_policy(principal.username, new)
        with self._db.begin() as s:
            s.get(User, principal.user_id).password_hash = hasher.hash(new)
            s.execute(delete(LoginSession).where(LoginSession.user_id == principal.user_id, LoginSession.id != principal.session_id))
        self._audit.record("user_admin", source=self._source, severity="low", actor=principal.username,
                           command="change password", reason="other sessions ended")


def _user_dict(u: User) -> dict:
    return {"id": u.id, "username": u.username, "role": u.role, "active": u.active,
            "created_at": u.created_at, "last_login": u.last_login, "locked": False}
