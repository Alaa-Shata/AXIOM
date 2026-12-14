# AXIOM

**Secure Industrial Control Systems and Cyberattack Simulation Platform**, by Team Vanguard.

An educational platform. It controls a servo "valve" on an Arduino UNO and
shows how three levels of protection change what an attacker can do.

| Version | Adds |
|---|---|
| V1 Basic protection | Strict command checks, safety limits, LEDs and buzzer |
| V2 Access control | Logins, roles, lockout, alerts, device lockdown |
| V3 Advanced security | HMAC-SHA256 signed commands, replay protection, lockdown that survives a reset |

Everything runs on this computer, without cloud services. It works fully without hardware.

## Start (Windows)

You need [uv](https://docs.astral.sh/uv/), Node.js 22 or newer, and for firmware the Arduino IDE 2.

```
scripts\setup.bat     once: installs packages into this folder and builds the interface
scripts\start.bat     opens http://localhost:8000
```

The first page asks you to create the administrator. There is no default password.

## Test

```
powershell -ExecutionPolicy Bypass -File scripts\test.ps1
```

Runs the backend tests, the firmware core compiled for the PC, the interface unit tests, the browser tests (needs
Google Chrome) and a build of all sketches. Current results are in [PROJECT_PLAN.md](PROJECT_PLAN.md).

## Develop

Run `scripts\start.ps1 -NoBrowser` and, in a second terminal, `npm run dev` in `frontend`. Then open
http://localhost:5173.

## Documents

- [Protocol](docs/PROTOCOL.md), [threat model and limits](docs/THREAT_MODEL.md), [architecture](docs/ARCHITECTURE.md)
- [Hardware, upload and checklist](docs/HARDWARE.md), [competition demonstration](docs/DEMO.md)
