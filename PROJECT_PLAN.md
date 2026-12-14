# Project plan

Deadline: Tuesday, 15 December 2026. Last updated: 14 December 2026.

**Verified** means an automated test or a real run on this computer. Nothing has run on the physical Arduino yet.

| # | Phase | State | Evidence |
|---|---|---|---|
| 1 | Environment and architecture | Verified | `docs/ARCHITECTURE.md`, `scripts/start.ps1` run |
| 2 | Protocol and threat model | Verified | `docs/PROTOCOL.md`; virtual device and firmware compared line by line |
| 3 | Backend and virtual Arduino | Verified | `tests/test_backend.py` |
| 4 | Login, roles, V1 and V2 | Verified | Same, including a check that every route needs a login |
| 5 | Interface and dashboard | Verified | `frontend/e2e/demo.spec.ts`, also at phone width |
| 6 | Interactive hardware visualization | Verified with the virtual device | Same, plus `indicators.test.ts` for timing |
| 7 | V3 cryptography | Verified on the PC | `tests/firmware/` |
| 8 | Firmware | Builds for the UNO; logic verified on the PC | Flash 14% / 14% / 42%, RAM 19% / 19% / 37% |
| 8b | Physical hardware | **Pending: needs the board** | Checklist in `docs/HARDWARE.md` |
| 9 | Attack simulation, analytics, audit log | Verified in the sandbox | V1 stops 3 of 8 attacks, V2 6, V3 8 |
| 10 | Digital twin | Verified | Browser test |
| 11 | Integration and end-to-end tests | Verified | 52 Python, 8 unit, 12 browser tests pass |
| 12 | Competition documents | Written | `docs/DEMO.md`; timing not rehearsed |
| 13 | AXIOM / Team Vanguard name | Verified | Browser tests. The database file name and `CG` in the protocol stay for compatibility |
| 14 | Tested servo mapping (1000–2000 µs, direct) in V1–V3 | Verified on the PC, not yet uploaded | `test_servo_uses_the_tested_mapping`, `test_live_path.py` |
| 15 | Industrial Cyber Range | Verified in simulation | `plant.test.ts`, three browser tests |

## Changed requirement (12 December)

The drag-and-drop electronics laboratory was replaced by the hardware visualization. Circuit editing, electrical
calculation and fault detection were dropped before any of it was built.

## To do before the competition

- [ ] Compare the wiring table in `docs/HARDWARE.md` with the assembled board
- [ ] Upload V3 (needs the team's approval) and go through the hardware checklist
- [ ] Run `scripts\setup.bat` on the computer used at the competition, with internet, at least a day before
- [ ] Rehearse `docs/DEMO.md` once with and once without the board

## Not verified

- The servo mapping was tested by the team with a separate sketch. AXIOM's own firmware has not run on the board
- Anything on the real UNO: timing, servo power, LEDs, buzzer, USB reconnection, EEPROM
- `scripts/setup.ps1` from start to finish on a clean computer. Its individual steps were run here by hand
- Browsers other than Google Chrome
