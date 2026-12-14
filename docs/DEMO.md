# Demonstration, about 8 minutes

Works without hardware. `frontend/e2e/demo.spec.ts` runs the same steps automatically.

**Before:** run `scripts\start.bat`, log in as administrator, create an `operator` and a `guest` under *Users*, and
open *Attack simulation* once. For a clean log, stop AXIOM and rename the `data` folder first (with a
provisioned V3 board keep it: it holds the board's key).

| Min | Show | Say |
|---|---|---|
| 0 | *Industrial Cyber Range → Full screen → Start demonstration* | One valve decides how much water reaches the homes. Our servo stands for that valve. |
| 1 | It sends ANGLE 60 | The order passes every check and the device acknowledges it. Flow and pressure are simulated: we have no such sensors. |
| 2 | It tampers with a command on **V1**, then on **V3** | The operator ordered 10°, the attacker made it 90°. V3 answers `BAD_MAC`. Both answers come from the running code. |
| 3 | It waits: press *Emergency lockdown*, then *Release lockdown* | Anyone on shift can stop it; only an administrator can restart it. The valve stays closed until a new order. |
| 4 | Leave full screen. *Replay attack → Compare V1, V2 and V3* | Same attack, same starting point. What each version lets through, and what it would do to the water supply. |
| 5 | *Hardware view*: click the transistor, then open the valve | Which wire carries the signal, and what happens inside the part. |
| 6 | *Attack simulation → Run all attacks* | All eight attacks against all three versions. It can be repeated at any time. |
| 7 | *Audit log → Verify* | Every step is recorded and sealed. |

*Pause*, *Next* and *Reset* control the demonstration. If 3D graphics fail on the computer, *Digital twin* has the same
problem; use *Valve control* and *Attack simulation* instead.

**With the real board:** connect it first (docs/HARDWARE.md). The demonstration then moves the real servo to 60° twice and
closes it on lockdown. Its attacks always stay in the sandbox. In *Attack simulation* choose *Test the real device*.

**Questions to expect**
- *Can it be broken?* Yes, with physical access: the key can be read from the Arduino. See the threat model.
- *Why is the valve closed on lockdown?* It is the safe state we assumed for this prototype. A cooling line might need
  the opposite.
- *Are flow, pressure and reservoir level measured?* No. A small formula in `frontend/src/lib/plant.ts` calculates them
  from the acknowledged valve angle.
- *Is the current animation real?* No. It shows the path, not a measurement.
