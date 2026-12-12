from dataclasses import dataclass

PERMISSIONS: dict[str, frozenset[str]] = {
    "guest": frozenset({"view"}),
    "operator": frozenset({"view", "control", "lockdown", "attack", "audit"}),
    "admin": frozenset({"view", "control", "lockdown", "attack", "audit", "admin"}),
}


@dataclass(frozen=True)
class Principal:
    user_id: int
    username: str
    role: str
    session_id: str = ""

    def can(self, permission: str) -> bool:
        return permission in PERMISSIONS.get(self.role, frozenset())
