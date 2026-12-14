"""Transports move one line to a device and return one reply line. Nothing above this layer
knows whether the device is virtual or physical."""

import contextlib
import os
import time
from typing import Protocol

import serial
from serial.tools import list_ports

from simulator.virtual_device import VirtualDevice


class TransportError(Exception):
    """The device did not answer or the link is gone."""


class Transport(Protocol):
    kind: str

    def request(self, line: bytes, timeout: float = 2.0) -> str: ...
    def close(self) -> None: ...


class VirtualTransport:
    kind = "simulation"

    def __init__(self, version: int):
        self.device = VirtualDevice(version)

    def request(self, line: bytes, timeout: float = 2.0) -> str:
        reply = self.device.receive(line)
        if reply is None:
            raise TransportError("no reply")
        return reply

    def close(self) -> None:
        pass


class SerialTransport:
    kind = "live"

    def __init__(self, port: str, baud: int = 9600, boot_timeout: float = 4.0):
        options = {} if os.name == "nt" else {"exclusive": True}  # Windows ports are always exclusive
        try:
            self._serial = serial.Serial(port, baud, timeout=0.1, write_timeout=2, **options)
        except (serial.SerialException, ValueError, OSError) as e:
            raise TransportError(f"cannot open {port}: {_reason(e)}") from e
        # Opening the port resets an UNO; wait for its boot line. A board without auto-reset
        # stays silent, so a timeout here is not an error: the handshake decides.
        deadline = time.monotonic() + boot_timeout
        with contextlib.suppress(TransportError):
            while "EVT BOOT" not in self._read_line(deadline):
                pass

    def _read_line(self, deadline: float) -> str:
        buffer = bytearray()
        try:
            while time.monotonic() < deadline:
                byte = self._serial.read(1)
                if byte == b"\n":
                    return buffer.decode("ascii", "replace").strip()
                buffer += byte
                if len(buffer) > 256:
                    raise TransportError("oversized reply")
        except (serial.SerialException, OSError) as e:
            raise TransportError(f"link lost: {_reason(e)}") from e
        raise TransportError("timeout")

    def request(self, line: bytes, timeout: float = 2.0) -> str:
        try:
            self._serial.reset_input_buffer()
            self._serial.write(line + b"\n")
        except (serial.SerialException, OSError) as e:
            raise TransportError(f"link lost: {_reason(e)}") from e
        # 9600 baud moves about one byte per millisecond.
        deadline = time.monotonic() + timeout + len(line) / 960
        while True:
            reply = self._read_line(deadline)
            if reply and not reply.startswith("EVT"):
                return reply

    def close(self) -> None:
        with contextlib.suppress(serial.SerialException, OSError):
            self._serial.close()


def _reason(e: Exception) -> str:
    text = str(e)
    if "PermissionError" in text or "Access is denied" in text:
        return "port is in use by another program. Close the Serial Monitor in the Arduino IDE"
    if "FileNotFoundError" in text:
        return "port not found"
    return "device disconnected or not responding"


def discover_ports() -> list[dict]:
    return [
        {"device": p.device, "description": p.description, "likely_arduino": p.vid in (0x2341, 0x2A03, 0x1A86)}
        for p in list_ports.comports()
    ]
