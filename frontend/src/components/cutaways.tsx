/** Simplified views inside four components. They follow the same state as the board. */
import type { ReactNode } from 'react'

const Frame = ({ label, children }: { label: string; children: ReactNode }) => (
  <svg viewBox="0 0 360 230" className="w-full rounded-[2px] border border-line bg-smoke" role="img" aria-label={label}>{children}</svg>
)
const Label = ({ x, y, children, anchor = 'start' }: { x: number; y: number; children: ReactNode; anchor?: 'start' | 'middle' | 'end' }) => (
  <text x={x} y={y} fontSize="13" fill="#b3a189" textAnchor={anchor}>{children}</text>
)

const Gear = ({ x, y, r, turn, color }: { x: number; y: number; r: number; turn: number; color: string }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn})`}>
    <circle r={r} fill="none" stroke={color} strokeWidth="7" strokeDasharray={`${(2 * Math.PI * r) / 24} ${(2 * Math.PI * r) / 24}`} />
    <circle r={r - 2} fill={color} /><circle r={r * 0.62} fill="none" stroke="#14100e" strokeOpacity=".35" strokeWidth="3" /><circle r="4" fill="#14100e" />
    <path d={`M0 ${-r * 0.55}V${-r + 4}`} stroke="#14100e" strokeOpacity=".6" strokeWidth="3" />
  </g>
)

export function ServoInside({ angle, moving }: { angle: number | null; moving: boolean }) {
  const a = angle ?? 0
  return (
    <Frame label="Inside the servo: motor, gears, potentiometer and control board">
      <rect x="20" y="30" width="320" height="165" rx="8" fill="#22384f" stroke="#7d9fc0" />
      <rect x="34" y="90" width="78" height="62" rx="6" fill="#8d9aa6" /><rect x="112" y="115" width="14" height="10" fill="#e8d9bf" />
      {moving && <path d="M44 104h58M44 121h58M44 138h58" className="flow" stroke="#ffd98a" strokeWidth="4" />}
      <Gear x={142} y={120} r={15} turn={a * 9} color="#e8d9a8" />
      <Gear x={186} y={120} r={26} turn={-a * 5} color="#f1f4f6" />
      <Gear x={252} y={120} r={37} turn={a} color="#e8d9a8" />
      <g transform={`rotate(${a} 252 120)`}><path d="M247 120 249 52h6l2 68z" fill="#fff" /></g>
      <path d="M299 82v74" stroke="#74b99d" strokeWidth="9" /><path d={`M289 ${156 - (a / 90) * 74}h20`} stroke="#e8d9bf" strokeWidth="4" />
      <rect x="34" y="166" width="160" height="18" rx="2" fill="#1f7a4b" />
      <Label x={73} y={82} anchor="middle">motor</Label><Label x={180} y={82} anchor="middle">gears</Label>
      <Label x={326} y={176} anchor="end">position dial</Label><Label x={114} y={179} anchor="middle"><tspan fill="#dff5e9">control board</tspan></Label>
      <Label x={20} y={216}>{angle === null ? 'No acknowledged angle' : `Pulse asks for ${Math.round(a)}°${moving ? ', motor turning' : ', motor holding'}`}</Label>
    </Frame>
  )
}

export const TransistorInside = ({ on }: { on: boolean }) => (
  <Frame label={`Inside the transistor: ${on ? 'base current flows, collector current follows' : 'switched off'}`}>
    {([[40, 'N  collector', '#3f5f74'], [96, 'P  base', on ? '#b5772a' : '#5a3a2a'], [130, 'N  emitter', '#3f5f74']] as const).map(([y, name, fill], i) => (
      <g key={name}><rect x="90" y={y} width="170" height={i === 1 ? 34 : 56} fill={fill} style={{ transition: 'fill .15s' }} /><text x="250" y={y + (i === 1 ? 22 : 33)} textAnchor="end" fontSize="13" fill="#e8d9bf">{name}</text></g>
    ))}
    <path d="M140 16v24M140 186v26M50 113h40" stroke="#b9c3cb" strokeWidth="4" />
    {on ? <><path d="M140 16V212" className="flow" stroke="#ffd98a" strokeWidth="7" /><path d="M50 113H118V212" className="flow" stroke="#fff3cf" strokeWidth="4" style={{ animationDuration: '1.4s' }} /></>
      : <path d="M124 92h32M124 134h32" stroke="#ef8468" strokeWidth="3" />}
    <Label x={152} y={26}>from buzzer</Label><Label x={152} y={212}>to ground</Label><Label x={14} y={104}>from D6</Label>
    <Label x={270} y={100}>{on ? 'Open' : 'Blocked'}</Label><Label x={270} y={118}>{on ? 'small current' : 'no base'}</Label><Label x={270} y={136}>{on ? 'lets a big one' : 'current'}</Label>{on && <Label x={270} y={154}>through</Label>}
  </Frame>
)

export function LedInside({ on, color }: { on: boolean; color: string }) {
  return (
    <Frame label={`Inside the LED: ${on ? 'electrons meet holes and give off light' : 'no current, no light'}`}>
      <path d="M110 200V95a70 70 0 0 1 140 0v105z" fill={color} opacity={on ? 0.28 : 0.1} stroke={color} />
      <path d="M140 226V150l-8-18h52v12l-18 6v76M222 226V112" fill="none" stroke="#b9c3cb" strokeWidth="7" />
      <rect x="146" y="106" width="34" height="13" fill="#a24b57" /><rect x="146" y="119" width="34" height="13" fill="#3f5f74" />
      <path d="M163 106C170 78 212 78 222 112" fill="none" stroke="#e8d9a8" strokeWidth="2" />
      {on && <>
        <path d="M222 226V112C212 78 170 78 163 106V132H140V226" className="flow" stroke="#fff3cf" strokeWidth="5" />
        {[-60, -30, 0, 30, 60].map((r, i) => <g key={r} transform={`rotate(${r} 163 118)`}><path d="M163 96V18" className="flow" stroke={color} strokeWidth="6" style={{ animationDelay: `${-i * 0.14}s` }} /></g>)}
      </>}
      <Label x={236} y={222}>+ anode</Label><Label x={126} y={222} anchor="end">cathode −</Label><Label x={18} y={34}>{on ? 'Giving light' : 'Dark'}</Label>
      <Label x={262} y={118}>semiconductor</Label><Label x={262} y={134}>chip</Label><path d="M258 120 184 119" stroke="#7a5a43" />
    </Frame>
  )
}

export const BuzzerInside = ({ on }: { on: boolean }) => (
  <Frame label={`Inside the buzzer: ${on ? 'the disc vibrates and makes sound' : 'silent'}`}>
    <path d="M70 190V80h66M224 80h66v110z" fill="none" stroke="#6b5a4b" strokeWidth="9" /><path d="M66 190h228" stroke="#6b5a4b" strokeWidth="9" />
    <g className={on ? 'shake' : ''}><path d={on ? 'M84 112Q180 92 276 112' : 'M84 112H276'} fill="none" stroke="#e8c268" strokeWidth="6" /><rect x="140" y="114" width="80" height="6" fill="#e8d9bf" /></g>
    <rect x="162" y="138" width="36" height="40" fill="#8d9aa6" />{[144, 152, 160, 168].map((y) => <path key={y} d={`M156 ${y}h48`} stroke="#c8743a" strokeWidth="5" />)}
    {on && <>{[0, 0.18, 0.36].map((d) => <path key={d} d="M140 62Q180 34 220 62" className="ring" fill="none" stroke="#e59a4f" strokeWidth="4" style={{ animationDelay: `${d}s` }} />)}<path d="M100 226V168H260V226" className="flow" stroke="#ffd98a" strokeWidth="5" /></>}
    <path d="M100 226v-36M260 226v-36" stroke="#b9c3cb" strokeWidth="4" />
    <Label x={18} y={34}>{on ? 'Sounding' : 'Silent'}</Label><Label x={300} y={114}>disc</Label><Label x={300} y={158}>coil</Label>
  </Frame>
)
