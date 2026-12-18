/** The assembled prototype, drawn from its wiring list. Purely a picture: state comes in as props. */
import type { KeyboardEvent, ReactNode } from 'react'
import type { Indicators } from '../lib/indicators'

export type PartId = 'uno' | 'breadboard' | 'psu' | 'servo' | 'green' | 'red' | 'ledres' | 'buzzer' | 'transistor' | 'baseres' | 'pulldown' | 'diode' | 'bulk' | 'ceramic' | 'wires'

// ---- geometry ----
const col = (i: number) => 466 + 16 * i
const pin = (n: number) => (n >= 8 ? 150 + (15 - n) * 15 : 280 + (7 - n) * 15)
const PIN_Y = 402
const UNO_GND = 165

// ---- wires, each drawn once ----
const W = {
  d7: `M${pin(7)} ${PIN_Y}C${pin(7)} 330 ${col(2)} 340 ${col(2)} 416`,
  d8: `M${pin(8)} ${PIN_Y}C${pin(8)} 290 ${col(9)} 290 ${col(9)} 416`,
  d6: `M${pin(6)} ${PIN_Y}C${pin(6)} 316 ${col(16)} 306 ${col(16)} 416`,
  d9: `M${pin(9)} ${PIN_Y}C${pin(9)} 70 ${col(26)} 90 ${col(26)} 320`,
  gnd: `M${UNO_GND} ${PIN_Y}C165 345 432 345 432 440C432 500 440 522 ${col(0)} 522`,
  psuPlus: `M330 106C400 106 410 268 ${col(0)} 268`,
  psuMinus: `M330 126C385 126 395 284 ${col(0)} 284`,
  bridge: `M${col(29)} 284C968 300 968 506 ${col(29)} 522`,
  servoSignal: `M${col(26)} 352C${col(26)} 372 960 402 1012 402`,
  servoPlus: `M${col(28)} 268C980 262 966 418 1012 418`,
  servoMinus: `M${col(27)} 284C950 290 950 434 1012 434`,
  greenGnd: `M${col(7)} 480V522`,
  redGnd: `M${col(14)} 480V522`,
  emitterGnd: `M${col(19)} 448V522`,
  collector: `M${col(21)} 432V384`,
  buzzerPlus: `M${col(24)} 352V268`,
}
const COLORS: Record<keyof typeof W, string> = {
  d7: '#39b77c', d8: '#d9484e', d6: '#d9b13b', d9: '#e08a3c', gnd: '#4a3b31', psuPlus: '#d2353c', psuMinus: '#4a3b31', bridge: '#4a3b31',
  servoSignal: '#e08a3c', servoPlus: '#d2353c', servoMinus: '#6b4a3a', greenGnd: '#4a3b31', redGnd: '#4a3b31', emitterGnd: '#4a3b31',
  collector: '#8a63c7', buzzerPlus: '#d2353c',
}

// ---- current paths, from source to return (conventional direction) ----
const toUno = `H${col(0)}C440 522 432 500 432 440C432 345 165 345 ${UNO_GND} ${PIN_Y}`
const toSupply = `H${col(29)}C968 506 968 300 ${col(29)} 284H${col(0)}C395 284 385 126 330 126`
const FLOW = {
  green: `${W.d7}V432H${col(7)}V522${toUno}`,
  red: `${W.d8}V432H${col(14)}V522${toUno}`,
  base: `${W.d6}V464H${col(20)}V440H${col(19)}V522${toUno}`,
  buzzer: `${W.psuPlus}H${col(24)}V352H${col(21)}V440H${col(19)}V522${toSupply}`,
  signal: `${W.d9}V352C${col(26)} 372 960 402 1012 402`,
  servo: `${W.psuPlus}H${col(28)}C980 262 966 418 1012 418`,
  servoBack: `M1012 434C950 434 950 290 ${col(27)} 284H${col(0)}C395 284 385 126 330 126`,
}

/** Where the line to the name plate starts. */
const ANCHOR: Record<PartId, [number, number]> = {
  uno: [300, 390], breadboard: [760, 250], psu: [250, 68], servo: [1077, 342], green: [col(6) + 8, 438], red: [col(13) + 8, 438], ledres: [col(11), 426],
  buzzer: [col(22) + 8, 310], transistor: [col(20), 410], baseres: [col(18), 458], pulldown: [col(20) + 6, 500], diode: [col(22) + 8, 378], bulk: [col(5) + 8, 192], ceramic: [col(11) + 8, 216], wires: [pin(7) + 10, 340],
}

export interface BoardProps {
  powered: boolean
  light: Indicators
  angle: number | null
  moving: boolean
  selected: PartId | null
  onSelect: (id: PartId) => void
}

export const PART_NAMES: Record<PartId, string> = {
  uno: 'Arduino UNO R3', breadboard: 'Breadboard', psu: '5 V / 2 A power supply', servo: 'Servo motor', green: 'Green LED', red: 'Red LED',
  ledres: '330 Ω LED resistors', buzzer: 'Active buzzer', transistor: '2N2222A transistor', baseres: '1 kΩ base resistor', pulldown: '10 kΩ pull-down resistor',
  diode: '1N4007 diode', bulk: '470 µF capacitor', ceramic: '100 nF capacitor', wires: 'Jumper wires',
}

export function Board({ powered, light, angle, moving, selected, onSelect }: BoardProps) {
  const Part = ({ id, children }: { id: PartId; children: ReactNode }) => (
    <g role="button" tabIndex={0} aria-label={PART_NAMES[id]} aria-pressed={selected === id} className="part cursor-pointer outline-none" data-selected={selected === id || undefined}
      onClick={() => onSelect(id)} onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id) } }}>
      <title>{PART_NAMES[id]}</title>{children}
    </g>
  )
  const part = (id: PartId, children: ReactNode) => Part({ id, children })
  const active = {
    d7: light.green, greenGnd: light.green, d8: light.red, redGnd: light.red, d6: light.buzzer, emitterGnd: light.buzzer, collector: light.buzzer,
    buzzerPlus: light.buzzer, d9: moving, servoSignal: moving, servoPlus: moving, servoMinus: moving, psuPlus: moving || light.buzzer,
    psuMinus: moving || light.buzzer, gnd: light.green || light.red || light.buzzer, bridge: light.buzzer,
  } satisfies Record<keyof typeof W, boolean>

  return (
    <svg viewBox="30 40 1150 640" className="w-full min-w-[760px]" role="group" aria-label="Assembled AXIOM prototype. Choose a component to learn about it.">
      <defs>
        <linearGradient id="uno" x2="0" y2="1"><stop stopColor="#1d6a68" /><stop offset="1" stopColor="#104745" /></linearGradient>
        <linearGradient id="metal" x2="0" y2="1"><stop stopColor="#dde5ec" /><stop offset=".5" stopColor="#97a5b2" /><stop offset="1" stopColor="#6f7e8c" /></linearGradient>
        <linearGradient id="can" x2="1"><stop stopColor="#17243a" /><stop offset=".4" stopColor="#3b5580" /><stop offset="1" stopColor="#121c2e" /></linearGradient>
        <linearGradient id="servo" x2="0" y2="1"><stop stopColor="#3b5f86" /><stop offset="1" stopColor="#22384f" /></linearGradient>
        <radialGradient id="plastic"><stop stopColor="#3a4450" /><stop offset="1" stopColor="#12171d" /></radialGradient>
        {([['green', '#3dffa8', '#1e7a50'], ['red', '#ff5c61', '#85262a']] as const).map(([n, on, off]) => (
          <g key={n}>
            <radialGradient id={`${n}-on`}><stop stopColor="#fff" /><stop offset=".35" stopColor={on} /><stop offset="1" stopColor={off} /></radialGradient>
            <radialGradient id={`${n}-off`} cx=".35" cy=".3"><stop stopColor="#ffffff66" /><stop offset=".3" stopColor={off} /><stop offset="1" stopColor={off} stopOpacity=".8" /></radialGradient>
            <radialGradient id={`${n}-glow`}><stop stopColor={on} stopOpacity=".65" /><stop offset="1" stopColor={on} stopOpacity="0" /></radialGradient>
          </g>
        ))}
        <pattern id="holes" x={col(0) - 8} y="312" width="16" height="16" patternUnits="userSpaceOnUse"><rect x="6" y="6" width="4" height="4" rx="1" fill="#6b5c49" /></pattern>
        <pattern id="railholes" x={col(0) - 8} y="260" width="16" height="16" patternUnits="userSpaceOnUse"><rect x="6" y="6" width="4" height="4" rx="1" fill="#6b5c49" /></pattern>
      </defs>

      {part('breadboard', <>
        <rect x="448" y="248" width="500" height="312" rx="7" fill="#dccfb8" stroke="#f0e6d2" strokeWidth="2" />
        <path d="M456 259h484M456 549h484" stroke="#cf4047" strokeWidth="1.5" /><path d="M456 293h484M456 511h484" stroke="#3567a8" strokeWidth="1.5" />
        <rect x="448" y="396" width="500" height="8" fill="#bfb097" />
        <rect x={col(0) - 8} y="260" width="480" height="32" fill="url(#railholes)" /><rect x={col(0) - 8} y="516" width="480" height="32" fill="url(#railholes)" transform="translate(0 -2)" />
        <rect x={col(0) - 8} y="312" width="480" height="80" fill="url(#holes)" /><rect x={col(0) - 8} y="408" width="480" height="80" fill="url(#holes)" />
      </>)}

      {part('psu', <>
        <rect x="70" y="66" width="260" height="104" rx="8" fill="#241b16" stroke="#7a5a43" strokeWidth="2" />
        <path d="M88 82v72M100 82v72M112 82v72" stroke="#0d0a08" strokeWidth="5" />
        <text x="140" y="108" fontSize="25" fontWeight="600" fill="#e8d9bf">5 V ⎓ 2 A</text><text x="140" y="134" fontSize="15" fill="#b3a189">External supply</text>
        <circle cx="303" cy="150" r="5" fill={powered ? '#3dffa8' : '#3d2b20'} />
        <path d="M324 106h12" stroke="#d2353c" strokeWidth="8" /><path d="M324 126h12" stroke="#4a3b31" strokeWidth="8" />
      </>)}

      {part('uno', <>
        <path d="M60 386h340l18 18v200l-18 24H60z" fill="url(#uno)" stroke="#3d8f89" strokeWidth="2" />
        <rect x="34" y="420" width="74" height="60" rx="3" fill="url(#metal)" /><rect x="40" y="556" width="62" height="50" rx="3" fill="#10161c" />
        <rect x="143" y="394" width="125" height="16" rx="2" fill="#11171d" /><rect x="273" y="394" width="120" height="16" rx="2" fill="#11171d" />
        <rect x="193" y="604" width="110" height="16" rx="2" fill="#11171d" /><rect x="313" y="604" width="84" height="16" rx="2" fill="#11171d" />
        {Array.from({ length: 14 }, (_, n) => <g key={n}><rect x={pin(n) - 2} y={PIN_Y - 2} width="4" height="4" fill="#caa64a" /><text x={pin(n)} y="424" textAnchor="middle" fontSize="10" fill="#d8f2f3" fontWeight={n >= 6 && n <= 9 ? 700 : 400}>{n}</text></g>)}
        <rect x={UNO_GND - 2} y={PIN_Y - 2} width="4" height="4" fill="#caa64a" /><text x={UNO_GND - 4} y="424" textAnchor="middle" fontSize="8" fill="#d8f2f3">GND</text>
        <rect x="222" y="520" width="150" height="38" rx="3" fill="#161c22" /><text x="297" y="544" textAnchor="middle" fontSize="12" fill="#8c98a3">ATmega328P</text>
        {Array.from({ length: 14 }, (_, i) => <path key={i} d={`M${230 + i * 10.3} 514v6M${230 + i * 10.3} 558v6`} stroke="#b9c3cb" strokeWidth="3" />)}
        <text x="128" y="490" fontSize="30" fontWeight="600" fill="#e4f6f6">UNO R3</text>
        <circle cx="376" cy="466" r="4" fill={powered ? '#3dffa8' : '#0c3b42'} /><text x="366" y="470" textAnchor="end" fontSize="11" fill="#d8f2f3">ON</text>
      </>)}

      {part('servo', <>
        <rect x="990" y="352" width="26" height="152" rx="3" fill="#22384f" /><rect x="1012" y="340" width="130" height="176" rx="6" fill="url(#servo)" stroke="#7d9fc0" strokeWidth="2" />
        <rect x="1010" y="394" width="10" height="48" fill="#0c1a2c" />
        <text x="1077" y="500" textAnchor="middle" fontSize="15" fill="#e8d9bf">SERVO</text>
        <circle cx="1077" cy="410" r="35" fill="#1b2e42" stroke="#7d9fc0" />
        <path d="M1077 358A52 52 0 0 1 1129 410" fill="none" stroke="#e0b868" strokeWidth="2" strokeDasharray="3 5" />
        <g transform={`rotate(${angle ?? 0} 1077 410)`} opacity={angle === null ? 0.35 : 1}>
          <path d="M1067 410 1072 356a5 5 0 0 1 10 0L1087 410 1082 438a5 5 0 0 1-10 0z" fill="#f1f4f6" stroke="#9aa7b3" />
          {[366, 380, 432].map((y) => <circle key={y} cx="1077" cy={y} r="2" fill="#6b5c49" />)}
        </g>
        <circle cx="1077" cy="410" r="7" fill="url(#metal)" />
        <text x="1077" y="545" textAnchor="middle" fontSize="20" fill="#e8d9bf" className="num">{angle === null ? 'unknown' : `${Math.round(angle)}°`}</text>
      </>)}

      {part('wires', (Object.keys(W) as (keyof typeof W)[]).map((k) => (
        <g key={k} fill="none" strokeLinecap="round">
          <path d={W[k]} stroke="transparent" strokeWidth="14" />
          <path d={W[k]} stroke="#0a0706" strokeWidth="6.5" opacity=".55" />
          <path d={W[k]} stroke={COLORS[k]} strokeWidth="4.5" style={{ filter: active[k] ? 'brightness(1.5)' : undefined, transition: 'filter .12s' }} />
        </g>
      )))}

      {part('bulk', <>
        <path d={`M${col(5)} 268V240M${col(6)} 284V240`} stroke="#b9c3cb" strokeWidth="2" />
        <rect x={col(5) - 9} y="192" width="34" height="56" rx="5" fill="url(#can)" /><path d={`M${col(6) + 2} 194v52`} stroke="#d8c9b0" strokeWidth="5" opacity=".75" />
        <text x={col(5) + 8} y="184" textAnchor="middle" fontSize="13" fill="#b3a189">470 µF</text>
      </>)}
      {part('ceramic', <>
        <path d={`M${col(11)} 268V238M${col(12)} 284V238`} stroke="#b9c3cb" strokeWidth="2" /><ellipse cx={col(11) + 8} cy="229" rx="17" ry="13" fill="#d48a35" />
        <text x={col(11) + 8} y="208" textAnchor="middle" fontSize="13" fill="#b3a189">100 nF</text>
      </>)}

      {part('ledres', <>
        <Resistor x1={col(2)} x2={col(6)} y={432} bands={['#e07b2c', '#e07b2c', '#7a4a25', '#c9a043']} /><Resistor x1={col(9)} x2={col(13)} y={432} bands={['#e07b2c', '#e07b2c', '#7a4a25', '#c9a043']} />
      </>)}
      {part('baseres', <Resistor x1={col(16)} x2={col(20)} y={464} bands={['#7a4a25', '#111', '#c22d2d', '#c9a043']} />)}
      {part('pulldown', <g transform={`rotate(90 ${col(20)} 480)`}><Resistor x1={col(20)} x2={col(20) + 42} y={480} bands={['#7a4a25', '#111', '#e07b2c', '#c9a043']} small /></g>)}

      {part('green', <Led x={col(6) + 8} name="green" on={light.green} pin="D7" />)}
      {part('red', <Led x={col(13) + 8} name="red" on={light.red} pin="D8" />)}

      {part('transistor', <>
        <path d={`M${col(19)} 448V432M${col(20)} 448V432M${col(21)} 432V426`} stroke="#b9c3cb" strokeWidth="2.5" />
        <path d={`M${col(19) - 8} 434a24 24 0 0 1 48 0z`} fill="url(#plastic)" stroke={light.buzzer ? '#e59a4f' : '#6b5a4b'} strokeWidth="1.5" />
        <text x={col(20)} y="429" textAnchor="middle" fontSize="9.5" fill="#d8c9b0">2N2222A</text>
        <text x={col(19)} y="443" textAnchor="middle" fontSize="9" fill="#4a3b31">E  B  C</text>
      </>)}
      {part('diode', <>
        <path d={`M${col(21)} 384H${col(24)}`} stroke="#b9c3cb" strokeWidth="2" /><rect x={col(21) + 9} y="378" width="30" height="12" rx="2" fill="#15191d" /><rect x={col(24) - 16} y="378" width="4" height="12" fill="#dfe5ea" />
      </>)}
      {part('buzzer', <>
        {light.buzzer && [0, 0.18, 0.36].map((d) => <circle key={d} cx={col(22) + 8} cy="338" r="40" fill="none" stroke="#e59a4f" strokeWidth="2.5" className="ring" style={{ animationDelay: `${d}s` }} />)}
        <g className={light.buzzer ? 'shake' : ''}><circle cx={col(22) + 8} cy="338" r="29" fill="url(#plastic)" stroke="#6b5a4b" strokeWidth="2" /><circle cx={col(22) + 8} cy="338" r="6" fill="#05080b" />
          <text x={col(22) + 26} y="324" textAnchor="middle" fontSize="13" fill="#d8c9b0">+</text></g>
      </>)}

      {selected && <Leader to={ANCHOR[selected]} name={PART_NAMES[selected]} />}

      {/* moving charge, above everything and never in the way of the pointer */}
      <g pointerEvents="none">
        {light.green && <Flow d={FLOW.green} color="#b9ffe0" />}
        {light.red && <Flow d={FLOW.red} color="#ffd0d1" />}
        {light.buzzer && <><Flow d={FLOW.base} color="#ffe9b0" slow /><Flow d={FLOW.buzzer} color="#ffd98a" /></>}
        {moving && <><Flow d={FLOW.signal} color="#ffd2a8" slow /><Flow d={FLOW.servo} color="#ffc0c2" /><Flow d={FLOW.servoBack} color="#c7d6e4" /></>}
      </g>
      <g fontSize="13" fill="#b3a189" pointerEvents="none">
        <text x={pin(9) - 4} y="322" textAnchor="end" fill="#e59a4f">D9</text>
        <text x="448" y="584">LED pins D7 and D8, buzzer pin D6, servo pin D9, common ground</text>
      </g>
    </svg>
  )
}

/** Ties the chosen part to its name above the bench. */
function Leader({ to: [x, y], name }: { to: [number, number]; name: string }) {
  const width = name.length * 10.5 + 36
  const left = Math.min(1180 - width - 8, Math.max(350, x - width / 2))
  return (
    <g pointerEvents="none" key={name}>
      <path d={`M${Math.min(left + width - 14, Math.max(left + 14, x))} 92V${Math.max(96, Math.min(y, 120))}L${x} ${y}`} fill="none" stroke="#e0b868" strokeWidth="1.5" />
      <circle cx={x} cy={y} r="4.5" fill="#14100e" stroke="#e0b868" strokeWidth="2" />
      <rect x={left} y="52" width={width} height="40" rx="2" fill="#14100e" stroke="#c49a4a" strokeWidth="1.5" />
      <text x={left + width / 2} y="78" textAnchor="middle" fontSize="19" fontWeight="500" fill="#e8d9bf">{name}</text>
    </g>
  )
}

const Flow = ({ d, color, slow }: { d: string; color: string; slow?: boolean }) => (
  <path d={d} className="flow" stroke={color} strokeWidth="4" style={slow ? { animationDuration: '1.3s' } : undefined} />
)

function Resistor({ x1, x2, y, bands, small }: { x1: number; x2: number; y: number; bands: string[]; small?: boolean }) {
  const w = small ? 28 : 40
  const left = (x1 + x2) / 2 - w / 2
  return (
    <>
      <path d={`M${x1} ${y}H${x2}`} stroke="#b9c3cb" strokeWidth="2" />
      <rect x={left} y={y - 6} width={w} height="12" rx="5" fill="#dcc094" stroke="#a98f66" />
      {bands.map((c, i) => <rect key={i} x={left + w * (0.16 + i * 0.19)} y={y - 6} width="3.4" height="12" fill={c} />)}
    </>
  )
}

const Led = ({ x, name, on, pin: label }: { x: number; name: 'green' | 'red'; on: boolean; pin: string }) => (
  <>
    <path d={`M${x - 8} 448V466M${x + 8} 448V480`} stroke="#b9c3cb" strokeWidth="2" />
    {on && <circle cx={x} cy="452" r="62" fill={`url(#${name}-glow)`} pointerEvents="none" />}
    <circle cx={x} cy="452" r="14" fill={`url(#${name}-${on ? 'on' : 'off'})`} stroke="#ffffff55" />
    <text x={x + 19} y="502" fontSize="11" fill="#4a3b31">{label}</text>
  </>
)

