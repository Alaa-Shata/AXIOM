"""Local configuration. Everything secret or stateful lives in the data directory."""

import getpass
import os
import secrets
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


@dataclass
class Config:
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("CYBERGUARD_DATA", ROOT / "data")))
    port: int = field(default_factory=lambda: int(os.environ.get("CYBERGUARD_PORT", "8000")))
    frontend_dist: Path = ROOT / "frontend" / "dist"
    # The Vite dev server is a different origin from the API.
    dev_origins: tuple[str, ...] = ("http://localhost:5173", "http://127.0.0.1:5173")

    @property
    def allowed_origins(self) -> set[str]:
        return {f"http://{h}:{self.port}" for h in ("localhost", "127.0.0.1")} | set(self.dev_origins)

    def prepare(self) -> None:
        if not self.data_dir.exists():
            self.data_dir.mkdir(parents=True)
            restrict_to_current_user(self.data_dir)


def restrict_to_current_user(path: Path) -> None:
    if os.name != "nt":
        path.chmod(0o700)
        return
    subprocess.run(
        ["icacls", str(path), "/inheritance:r", "/grant:r", f"{getpass.getuser()}:(OI)(CI)F"],
        check=True, capture_output=True,
    )


def load_or_create_secret(path: Path) -> bytes:
    try:
        return bytes.fromhex(path.read_text("ascii"))
    except FileNotFoundError:
        key = secrets.token_bytes(32)
        with path.open("x", encoding="ascii") as f:
            f.write(key.hex())
        return key
