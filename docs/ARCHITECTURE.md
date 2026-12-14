# Architecture

```
Browser (React)  ──HTTP, WebSocket──  Backend (FastAPI)  ──Transport──  Device
                                                              ├─ SerialTransport   Arduino UNO
                                                              └─ VirtualTransport  simulator/virtual_device.py
```

| Layer | Where | Responsibility |
|---|---|---|
| Presentation | `frontend/src/pages`, `components` | Shows state, sends requests. Enforces nothing |
| API | `backend/app/main.py`, `hub.py` | Input shapes, login and role per route, live updates |
| Application services | `backend/app/services/` | `control` command path, `lockdown`, `attacks`, `analytics` |
| Security services | `services/auth.py`, `audit.py`, `detection.py`, `security/rbac.py` | Accounts, sessions, log chain, rules |
| Device abstraction | `backend/app/devices/client.py`, `manager.py` | Protocol, V3 sessions, one active device, reconnection |
| Transport | `backend/app/devices/transport.py` | One line out, one line back |
| Simulation | `simulator/virtual_device.py` | A device that follows the same protocol |
| Storage | `backend/app/db.py` | SQLite models and settings |
| Firmware | `firmware/lib/AXIOM` | `AxiomCore.h` logic, `Axiom.h` UNO pins |

## Decisions worth knowing

- **One command path.** Every valve command goes through `ControlService.submit()`. The attack lab builds a second
  instance of the same class around a separate virtual device, so its results come from the code that protects
  the main system.
- **No fallback.** `DeviceManager` is in simulation *or* live mode. When live hardware disappears, values become
  unknown and commands fail until it returns or an administrator switches mode.
- **The firmware core runs on the PC too.** `tests/firmware/` compiles `AxiomCore.h` with a PC compiler and
  compares it line by line with the virtual device. Board-specific code (`Axiom.h`) is compiled but can only be
  tested on the real UNO.
- **LEDs and buzzer in the interface are derived** from device replies with the timing table in the protocol.
- **React Flow is not used.** No page has an editable graph; plain elements and SVG were enough.
- **Two rule sets, one detector.** The sandbox runs its own `Detector` with the configured rules, so tests show which
  alerts would fire without locking the real system.

## Runtime files

`data/` (ignored by Git, readable by the current Windows user and administrators only): `cyberguard.sqlite3`, `audit.key`, `audit.head`,
`device_keys.json`. Deleting the folder resets AXIOM. A V3 board then has to be erased and provisioned again.

## Industrial Cyber Range

A page on top of the existing services, without its own control path:

- **Valve:** the same `POST /api/valve` as everywhere else. The 3D valve follows the angle the active device acknowledged
  (`device.acknowledged` in the shared state), so Live mode moves the servo and the picture together.
- **Water:** `frontend/src/lib/plant.ts` calculates flow, pressure and reservoir level from that angle. It is a teaching
  formula with compressed time, shown as simulated. No hydraulic engine, no measurement.
- **Attacks:** `POST /api/attacks/run` with `start_angle: 45`, always in the sandbox. The scene replays the returned steps;
  the consequence is calculated from the valve movements the engine really accepted. A command or lockdown on the active
  device ends the replay.
- **Scene:** `frontend/src/components/facility.tsx`. All shapes and textures are made in code, so it works offline. On slow
  graphics it lowers the resolution. With reduced motion set, the camera jumps and the beacons do not turn.
