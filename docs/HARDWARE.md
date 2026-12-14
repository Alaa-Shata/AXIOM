# Hardware

## Wiring

| From | To |
|---|---|
| D7 | 330 Ω → green LED anode; cathode → ground |
| D8 | 330 Ω → red LED anode; cathode → ground |
| D6 | 1 kΩ → 2N2222A base; 10 kΩ from base to ground |
| 2N2222A emitter / collector | Ground / buzzer minus |
| Buzzer plus | +5 V external |
| 1N4007 | Across the buzzer, stripe to +5 V |
| D9 | Servo signal |
| Servo plus / minus | +5 V external / ground |
| 470 µF and 100 nF | Across +5 V and ground |
| External supply ground | Arduino GND (common ground) |

The pin numbers and parts come from the project brief. The paths between them are the standard circuit for these
parts and were **not checked against the assembled board**. Compare them before the first power-up and correct
this table and `frontend/src/components/board.tsx` if yours differs. The pin order of a 2N2222A depends on its
package: check the datasheet of the one you have.

Do not connect the external +5 V to the Arduino's 5V pin while USB is plugged in.

## First use with the real board

1. Disconnect the servo arm from the valve.
2. Build: `scripts\firmware.ps1 v3`.
3. Upload: `scripts\firmware.ps1 v3 -Upload -Port COM3`, then type `UPLOAD`. The servo goes to 0°.
4. Start AXIOM, open *Connection*, choose the port, *Connect hardware*, and confirm creating the key.
5. Send CLOSE, then 10°, 20° and so on. The pulses are 1000 µs at 0° and 2000 µs at 90°, as in the team's tested
   sketch. *Limits and calibration* can only narrow that range. Stop if the servo hums against a stop.
6. Attach the arm and go through the checklist.

## Checklist (needs the physical board)

Nothing here has been run yet. Tick it off on the real prototype.

- [ ] OPEN, CLOSE and ANGLE 45 move the servo to the matching position
- [ ] Green LED lights for an accepted command
- [ ] Red LED and buzzer react to a rejected command (send one as a guest)
- [ ] The buzzer stays silent while the board starts
- [ ] The Arduino does not reset when the servo moves quickly between 0° and 90°
- [ ] Emergency lockdown closes the valve, and still holds after pressing the Arduino's reset button
- [ ] Unplugging USB shows "connection lost"; plugging it in again reconnects
- [ ] All attacks run on the real device with the same results as the sandbox

## Changing version on the real board

Upload `v1`, `v2` or `v3`. V1 and V2 need the demonstration profile to connect. The V3 key stays in EEPROM
meanwhile, so V3 works again without provisioning. To erase it, upload `eeprom_reset`, then `v3`.
