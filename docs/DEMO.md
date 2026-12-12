# Demonstration, about 7 minutes

Works without hardware. `frontend/e2e/demo.spec.ts` runs the same steps automatically.

**Before:** run `scripts\start.bat`, log in as administrator, create an `operator` and a `guest` under *Users*, and
open *Attack simulation* once. For a clean log, stop CyberGuard and rename the `data` folder first (with a
provisioned V3 board keep it: it holds the board's key).

| Min | Show | Say |
|---|---|---|
| 0 | *Command center* | A command passes access control, the lockdown gate, the cable and the firmware before the valve moves. |
| 1 | *Digital twin*: open, then 35° | Commanded, acknowledged and measured are separate. We have no sensor, so we do not claim a measurement. |
| 2 | *Hardware view*: click the transistor, then open the valve | Which wire carries the signal, and what happens inside the part. |
| 3 | *Attack simulation*: command tampering on **V2** | The operator asked for 10°, the attacker made it 90°. Logins do not help on the cable. |
| 4 | The same on **V3**, then the replay attack | The firmware answers `BAD_MAC` and `REPLAY`. The answers come from the running code. |
| 5 | *Run all attacks* | The comparison of V1, V2 and V3. It can be repeated at any time. |
| 6 | As guest: controls are off. As operator: *Emergency lockdown* | Anyone on shift can stop it; only an administrator can restart it. |
| 7 | As administrator: release, then *Audit log → Verify* | Every step is recorded and sealed. |

**With the real board:** connect it first (docs/HARDWARE.md). In *Attack simulation* choose *Test the real device*.

**Questions to expect**
- *Can it be broken?* Yes, with physical access: the key can be read from the Arduino. See the threat model.
- *Why is the valve closed on lockdown?* It is the safe state we assumed for this prototype. A cooling line might need
  the opposite.
- *Is the current animation real?* No. It shows the path, not a measurement.
