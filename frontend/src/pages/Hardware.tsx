import { useState } from 'react'
import { Board, PART_NAMES, type PartId } from '../components/board'
import { BuzzerInside, LedInside, ServoInside, TransistorInside } from '../components/cutaways'
import { Note, Panel } from '../components/ui'
import { PositionReadout, ValveControls } from '../components/valve'
import { useIndicators, useRampedAngle } from '../lib/indicators'
import { useStore } from '../lib/store'

const ABOUT: Record<PartId, { what: string; here: string; wiring: string }> = {
  uno: { what: 'A small computer that runs one program and switches its pins on and off.', here: 'It checks every command itself, even when the computer it is plugged into has been compromised.', wiring: 'D6 buzzer, D7 green LED, D8 red LED, D9 servo, GND to the common ground, USB to the computer.' },
  breadboard: { what: 'A board that joins wires without solder. Holes in the same short column are connected inside.', here: 'It holds the LEDs, the buzzer stage and the capacitors.', wiring: 'Top rails carry +5 V and ground. The lower blue rail is the common ground.' },
  psu: { what: 'Turns mains power into a steady 5 V, up to 2 A.', here: 'It feeds the servo and the buzzer. A moving servo can draw more than the Arduino can supply.', wiring: '+5 V to the red rail, ground to the blue rail. Its ground must be joined to the Arduino ground.' },
  servo: { what: 'A motor with gears and its own position control. The length of a repeated pulse tells it which angle to hold.', here: 'It stands in for the industrial valve. 0° is closed and 90° is fully open.', wiring: 'Signal from D9, power from the 5 V rail, ground to the common ground.' },
  green: { what: 'Gives green light when current flows from anode to cathode.', here: 'Lights for 0.8 seconds when the device accepts a command.', wiring: 'D7, then a 330 Ω resistor, then the LED, then ground.' },
  red: { what: 'Gives red light when current flows from anode to cathode.', here: 'Lights for 0.8 seconds after a rejection and stays on during a lockdown.', wiring: 'D8, then a 330 Ω resistor, then the LED, then ground.' },
  ledres: { what: 'A resistor limits how much current can flow.', here: 'One per LED. Without it the LED and the Arduino pin could be damaged.', wiring: 'Between D7 or D8 and the long leg of the LED.' },
  buzzer: { what: 'Makes a tone by itself as soon as it has power.', here: 'Sounds briefly for rejected commands and in pulses when a lockdown starts.', wiring: '+5 V to its plus side. Its minus side goes through the transistor to ground.' },
  transistor: { what: 'An electronic switch: a small current into the base lets a larger current pass from collector to emitter.', here: 'Switches the buzzer, so the Arduino pin does not have to carry its current.', wiring: 'Base from D6 through 1 kΩ, collector to the buzzer, emitter to ground.' },
  baseres: { what: 'A resistor limits how much current can flow.', here: 'Keeps the current from D6 into the transistor base small.', wiring: 'Between D6 and the base of the transistor.' },
  pulldown: { what: 'Holds a point at 0 V when nothing else drives it.', here: 'Keeps the buzzer silent while the Arduino starts and its pins are not yet set.', wiring: 'Between the base of the transistor and ground.' },
  diode: { what: 'Lets current pass in one direction only.', here: 'Catches the voltage spike when the buzzer switches off and protects the transistor.', wiring: 'Across the buzzer, with the stripe towards +5 V.' },
  bulk: { what: 'Stores charge and gives it back quickly.', here: 'Covers the sudden demand when the servo starts, so the voltage does not dip.', wiring: 'Across the +5 V and ground rails. The striped side is minus.' },
  ceramic: { what: 'A small, very fast capacitor.', here: 'Filters short electrical noise that the large capacitor is too slow for.', wiring: 'Across the +5 V and ground rails. It has no plus or minus side.' },
  wires: { what: 'Carry power and signals between the parts.', here: 'Wires brighten while the part they serve is active.', wiring: 'Red is +5 V, grey is ground. Orange, yellow, green and red signal wires come from the Arduino pins.' },
}

export default function Hardware() {
  const device = useStore((s) => s.snapshot!.device)
  const [selected, setSelected] = useState<PartId>('servo')
  const connected = device.status === 'connected'
  const light = useIndicators()
  const ramp = useRampedAngle(connected ? device.acknowledged : null)
  const angle = connected && device.acknowledged !== null ? ramp.angle : null
  const moving = angle !== null && ramp.moving
  const about = ABOUT[selected]
  const inside = {
    servo: <ServoInside angle={angle} moving={moving} />,
    transistor: <TransistorInside on={light.buzzer} />,
    green: <LedInside on={light.green} color="#3dffa8" />,
    red: <LedInside on={light.red} color="#ff5c61" />,
    buzzer: <BuzzerInside on={light.buzzer} />,
  }[selected as string]

  return (
    <div className="space-y-4">
      {!connected && <Note tone="warn">No device is connected, so the board is shown at rest and the valve position is unknown.</Note>}
      <Panel title={device.mode === 'live' ? 'Prototype, following the real device' : 'Prototype, following the virtual device'}>
        <div className="relative overflow-x-auto"><Board powered={connected} light={light} angle={angle} moving={moving} selected={selected} onSelect={setSelected} /></div>
        <p className="mt-2 text-[0.9rem] text-dim">
          The picture follows what the device acknowledged. LEDs, sound, motion and current are shown as the firmware should drive them. They are not measurements, and the moving dots explain the path of the current, not its size.
        </p>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-[1.5fr_1fr]">
        <Panel title={PART_NAMES[selected]} aside={
          <select aria-label="Choose a component" className="field w-auto! py-1!" value={selected} onChange={(e) => setSelected(e.target.value as PartId)}>
            {(Object.keys(PART_NAMES) as PartId[]).map((id) => <option key={id} value={id}>{PART_NAMES[id]}</option>)}
          </select>}>
          <div className={inside ? 'grid gap-5 md:grid-cols-2' : ''}>
            {inside && <div>{inside}<p className="mt-1 text-[0.85rem] text-dim">Simplified view of the inside.</p></div>}
            <dl className="space-y-3">
              {([['What it does', about.what], ['Its job here', about.here], ['Wiring', about.wiring]] as const).map(([k, v]) => <div key={k}><dt className="text-[0.9rem] text-dim">{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </div>
        </Panel>
        <Panel title="Try it"><ValveControls /><div className="mt-4 border-t border-line pt-2"><PositionReadout /></div></Panel>
      </div>
    </div>
  )
}
