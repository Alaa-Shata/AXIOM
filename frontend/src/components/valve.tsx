import { useEffect, useState } from 'react'
import { message, sendCommand } from '../lib/api'
import { useRampedAngle } from '../lib/indicators'
import { useStore } from '../lib/store'
import type { CommandResult } from '../lib/types'
import { Button, degrees, Note, Outcome } from './ui'

const CX = 250
const CY = 170
/** 0 degrees is across the pipe (up), 90 along it (right): the pointer sits on the same shaft as the disc. */
const point = (angle: number, r: number) => {
  const a = ((angle - 90) * Math.PI) / 180
  return `${(CX + r * Math.cos(a)).toFixed(2)} ${(CY + r * Math.sin(a)).toFixed(2)}`
}
const arc = (from: number, to: number, r: number) => `M${point(from, r)}A${r} ${r} 0 0 1 ${point(to, r)}`

/** The valve as an instrument: pipe, disc and a brass quarter-turn scale. `preview` marks an angle not sent yet. */
export function ValveGauge({ preview }: { preview?: number }) {
  const device = useStore((s) => s.snapshot?.device)
  const { angle } = useRampedAngle(device?.acknowledged ?? null)
  const known = device?.acknowledged != null
  const open = Math.sin((angle * Math.PI) / 180)
  return (
    <svg viewBox="0 -5 560 309" className="w-full" role="img"
      aria-label={known ? `Valve target acknowledged at ${device.acknowledged} degrees` : 'Valve position unknown'}>
      <defs>
        <linearGradient id="g-pipe" x2="0" y2="1"><stop stopColor="#241a15" /><stop offset=".22" stopColor="#7d5843" /><stop offset=".5" stopColor="#4a3024" /><stop offset="1" stopColor="#17110e" /></linearGradient>
        <linearGradient id="g-brass" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f0d494" /><stop offset=".4" stopColor="#b08538" /><stop offset=".7" stopColor="#6e5122" /><stop offset="1" stopColor="#d1a552" /></linearGradient>
        <linearGradient id="g-disc" x2="1"><stop stopColor="#8d6b30" /><stop offset=".45" stopColor="#f3dca6" /><stop offset="1" stopColor="#7c5c28" /></linearGradient>
        <radialGradient id="g-bore"><stop offset=".55" stopColor="#0d0a08" /><stop offset="1" stopColor="#241a15" /></radialGradient>
        <clipPath id="g-port"><circle cx={CX} cy={CY} r="88" /></clipPath>
      </defs>
      {/* pipe with flanges */}
      <path d="M0 118H560V222H0z" fill="url(#g-pipe)" />
      {[34, 112, 372, 516].map((x) => <g key={x}><rect x={x} y="102" width="16" height="136" rx="2" fill="url(#g-pipe)" stroke="#14100e" />{[114, 142, 198, 226].map((y) => <circle key={y} cx={x + 8} cy={y} r="3.4" fill="#c49a4a" />)}</g>)}
      {/* bore seen through the port */}
      <circle cx={CX} cy={CY} r="124" fill="#1c1613" stroke="#14100e" strokeWidth="3" />
      <circle cx={CX} cy={CY} r="88" fill="url(#g-bore)" />
      <g clipPath="url(#g-port)">
        <path d="M0 128H560M0 212H560" stroke="#5a3a2a" strokeWidth="6" />
        {known && <>
          <rect x="150" y="131" width="100" height="78" fill="#4f8791" opacity=".55" />
          <rect x="250" y="131" width="100" height="78" fill="#4f8791" opacity={0.55 * open} />
          {angle > 3 && [144, 162, 180, 198].map((y, i) => (
            <path key={y} d={`M160 ${y}H342`} className="flow" stroke="#b9d6da" strokeWidth="3.6" style={{ animationDuration: `${1.7 - angle / 75}s`, animationDelay: `${-i * 0.23}s` }} />
          ))}
        </>}
        {/* disc: across the pipe when closed, along it when open */}
        <g transform={`rotate(${angle} ${CX} ${CY})`}>
          <rect x={CX - 6} y={CY - 38} width="12" height="76" rx="5" fill={known ? 'url(#g-disc)' : '#5a3a2a'} stroke="#14100e" />
        </g>
      </g>
      <circle cx={CX} cy={CY} r="90" fill="none" stroke="url(#g-brass)" strokeWidth="6" />
      {Array.from({ length: 12 }, (_, i) => <circle key={i} cx={CX + 106 * Math.cos((i * Math.PI) / 6 + 0.26)} cy={CY + 106 * Math.sin((i * Math.PI) / 6 + 0.26)} r="4" fill="#7a5a43" stroke="#14100e" />)}
      {/* quarter-turn scale */}
      <path d={arc(-4, 94, 138)} fill="none" stroke="#14100e" strokeWidth="26" />
      <path d={arc(-4, 94, 138)} fill="none" stroke="#2a1e18" strokeWidth="22" />
      {known && angle > 0.5 && <path d={arc(0, angle, 138)} fill="none" stroke="#c49a4a" strokeWidth="6" />}
      {Array.from({ length: 19 }, (_, i) => i * 5).map((a) => (
        <path key={a} d={`M${point(a, a % 30 ? (a % 10 ? 145 : 142) : 128)}L${point(a, 149)}`} stroke={a % 30 ? '#8a6a50' : '#e8d9bf'} strokeWidth={a % 30 ? 1.5 : 2.5} />
      ))}
      {[0, 30, 60, 90].map((a) => { const [x, y] = point(a, 164).split(' '); return <text key={a} x={x} y={Number(y) + 5} textAnchor="middle" className="fig" fontSize="17" fill="#b3a189">{a}</text> })}
      {preview !== undefined && known && preview !== device.acknowledged && (
        <g><path d={`M${point(preview, 100)}L${point(preview, 150)}`} stroke="#e8d9bf" strokeWidth="2" strokeDasharray="4 4" /><circle cx={point(preview, 150).split(' ')[0]} cy={point(preview, 150).split(' ')[1]} r="5" fill="#14100e" stroke="#e8d9bf" strokeWidth="2" /></g>
      )}
      {known && <g transform={`rotate(${angle} ${CX} ${CY})`}><path d={`M${CX - 5} ${CY - 92}L${CX} ${CY - 142}L${CX + 5} ${CY - 92}z`} fill="#f3dca6" stroke="#14100e" /></g>}
      <circle cx={CX} cy={CY} r="8" fill="url(#g-brass)" stroke="#14100e" strokeWidth="1.5" />
      {/* reading */}
      <text x="552" y="60" textAnchor="end" className="fig" fontSize="76" fill="#e8d9bf">{known ? `${Math.round(angle)}°` : '–'}</text>
      <text x="548" y="88" textAnchor="end" fontSize="17" fill="#b3a189">
        {!known ? 'unknown' : angle < 0.5 ? 'closed' : angle > 89.5 ? 'fully open' : 'partly open'}
      </text>
    </svg>
  )
}

/** The three kinds of position, never mixed up. */
export function PositionReadout({ wide }: { wide?: boolean }) {
  const d = useStore((s) => s.snapshot?.device)
  const rows: [string, string, string][] = [
    ['Commanded', degrees(d?.requested), 'the last angle this platform asked for'],
    [d?.mode === 'live' ? 'Acknowledged' : 'Acknowledged (virtual device)', degrees(d?.acknowledged), 'the target the device confirmed'],
    ['Measured', 'not available', 'the hardware has no position sensor'],
  ]
  return (
    <dl className={wide ? 'grid gap-x-6 sm:grid-cols-3' : ''}>
      {rows.map(([name, value, hint]) => (
        <div key={name} className={`flex items-baseline justify-between gap-3 border-t border-line py-3 ${wide ? 'sm:flex-col sm:justify-start sm:gap-1' : ''}`}>
          <dt className="min-w-0">{name}<span className="block text-[0.9rem] text-dim">{hint}</span></dt>
          <dd className={`shrink-0 ${wide ? 'sm:mt-auto' : ''} ${name === 'Measured' ? 'text-dim' : 'fig text-[1.9rem]'}`}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Why control is not possible right now, or null. The backend decides again on its own. */
export function useControlBlock(): string | null {
  const { snapshot, user, linked } = useStore()
  if (!snapshot || !linked) return 'Waiting for the backend.'
  if (snapshot.device.status !== 'connected') return 'No device is connected.'
  if (snapshot.lockdown.active) return 'Emergency lockdown is active. An administrator has to release it first.'
  if (user?.role === 'guest' && (snapshot.device.version >= 2 || snapshot.device.mode === 'live')) return 'Guests can watch, but not control the valve.'
  return null
}

export function ValveControls({ onPick }: { onPick?: (angle: number) => void }) {
  const snapshot = useStore((s) => s.snapshot)
  const role = useStore((s) => s.user?.role)
  const blocked = useControlBlock()
  const acknowledged = snapshot?.device.acknowledged
  const [angle, setAngle] = useState(acknowledged ?? 0)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CommandResult | null>(null)
  const [error, setError] = useState('')
  const limit = role === 'operator' && (snapshot?.device.version ?? 3) >= 2 ? (snapshot?.operator_max ?? 90) : 90

  useEffect(() => { if (acknowledged != null) setAngle(acknowledged) }, [acknowledged])
  useEffect(() => onPick?.(angle), [angle, onPick])

  const send = async (command: string) => {
    setBusy(true)
    setError('')
    try {
      setResult(await sendCommand(command))
    } catch (e) {
      setResult(null)
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const off = busy || blocked !== null

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2">
        <Button className="min-h-14 text-lg" disabled={off || limit < 90} onClick={() => send('OPEN')}>Open</Button>
        <Button className="min-h-14 text-lg" disabled={off} onClick={() => send('CLOSE')}>Close</Button>
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="angle" className="font-medium">Angle</label>
          <output htmlFor="angle" className="fig text-[2rem]">{angle}°</output>
        </div>
        <input id="angle" type="range" min={0} max={90} value={angle} disabled={off} className="fader"
          style={{ '--fill': `${(angle / 90) * 100}%` } as React.CSSProperties} onChange={(e) => setAngle(Number(e.target.value))} />
        <div aria-hidden className="mx-[10px] flex h-2 justify-between">{Array.from({ length: 10 }, (_, i) => <span key={i} className={`w-px ${i % 3 ? 'h-1 bg-edge' : 'h-2 bg-dim'}`} />)}</div>
        <div className="mt-1 flex justify-between text-[0.9rem] text-dim"><span>0° closed</span><span>90° open</span></div>
        <Button tone="primary" className="mt-4 min-h-12 w-full" busy={busy} disabled={off || angle > limit} onClick={() => send(`ANGLE ${angle}`)}>Move to {angle}°</Button>
        {limit < 90 && <p className="mt-2 text-dim">Operators may open the valve to {limit}° at most.</p>}
      </div>
      {blocked && <Note tone="warn">{blocked}</Note>}
      {error && <Note tone="bad">{error}</Note>}
      {result && !error && (
        <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-l-[3px] bg-raised px-3 py-2 ${result.accepted ? 'border-ok' : 'border-bad'}`}>
          <Outcome accepted={result.accepted} />
          <span className="code">{result.command}</span>
          <span className="text-dim">{result.accepted ? result.reason : `${result.layer}: ${result.reason}`}</span>
        </div>
      )}
    </div>
  )
}
