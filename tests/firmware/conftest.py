"""Compiles the firmware core for the PC and wraps it as a backend Transport."""

import hashlib
import subprocess
import sys
from pathlib import Path

import pytest

from backend.app.devices.transport import TransportError

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / "build" / "harness"
CORE = ROOT / "firmware" / "lib" / "CyberGuard" / "src"
CRYPTO = ROOT / ".arduino" / "libraries" / "Crypto" / "src"
HARNESS = Path(__file__).with_name("host_harness.cpp")


def build(version: int) -> Path:
    sources = [HARNESS]
    if version == 3:
        if not CRYPTO.exists():
            pytest.fail("Arduino Crypto library missing: run scripts/setup.ps1")
        sources += [CRYPTO / f for f in ("SHA256.cpp", "Hash.cpp", "Crypto.cpp")]
    digest = hashlib.sha256((CORE / "CyberGuardCore.h").read_bytes() + HARNESS.read_bytes()).hexdigest()[:12]
    exe = BUILD / f"v{version}-{digest}.exe"
    if not exe.exists():
        BUILD.mkdir(parents=True, exist_ok=True)
        done = subprocess.run(
            [sys.executable, "-m", "ziglang", "c++", "-std=c++11", "-O1", f"-DCG_VERSION={version}", f"-I{CORE}", f"-I{CRYPTO}",
             "-fsanitize=undefined", "-fsanitize-trap=undefined", "-o", str(exe), *map(str, sources)],
            capture_output=True, text=True)
        assert done.returncode == 0, done.stderr
    return exe


class FirmwareTransport:
    """The compiled firmware behind the same interface as a serial port."""

    kind = "firmware"

    def __init__(self, version: int):
        self._process = subprocess.Popen([build(version)], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.boot_lines = self._read()

    def _read(self) -> list[str]:
        lines = []
        while (line := self._process.stdout.readline().decode("ascii").strip()) != ".":
            assert self._process.poll() is None, "firmware harness crashed"
            lines.append(line)
        return lines

    def control(self, request: str) -> list[str]:
        self._process.stdin.write(request.encode() + b"\n")
        self._process.stdin.flush()
        return self._read()

    def feed(self, data: bytes) -> list[str]:
        return self.control(f"F {data.hex()}")

    def request(self, line: bytes, timeout: float = 2.0) -> str:
        replies = [r for r in self.feed(line + b"\n") if not r.startswith("EVT")]
        if not replies:
            raise TransportError("timeout")
        return replies[0]

    def advance(self, ms: int) -> list[str]:
        return self.control(f"T {ms}")

    def reset(self) -> None:
        self.control("R")

    def status(self) -> dict[str, int]:
        return {k: int(v) for k, v in (pair.split("=") for pair in self.control("S")[0].split())}

    def close(self) -> None:
        self._process.kill()
        self._process.wait()


@pytest.fixture
def firmware():
    opened = []

    def start(version: int) -> FirmwareTransport:
        opened.append(FirmwareTransport(version))
        return opened[-1]

    yield start
    for t in opened:
        t.close()
