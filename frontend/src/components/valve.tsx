import { useEffect, useState } from 'react'
import { message, sendCommand } from '../lib/api'
import { useRampedAngle } from '../lib/indicators'
import { useStore } from '../lib/store'
import type { CommandResult } from '../lib/types'
import { Button, degrees, Note, Outcome } from './ui'

const point = (angle: number, r: number) => {
  const a = ((180 + angle) * Math.PI) / 180
  return `${130 + r * Math.cos(a)} ${140 + r * Math.sin(a)}`
}

/** Quarter-turn gauge with the pipe and disc seen from the side. */
export function ValveGauge() {
  const device = useStore((s) => s.snapshot?.device)
  const { angle } = useRampedAngle(device?.acknowledged ?? null)
  const known = device?.acknowledged != null
  return (
    <svg viewBox="0 0 300 190" className="w-full" role="img"
      aria-label={known ? `Valve target acknowledged at ${device.acknowledged} degrees` : 'Valve position unknown'}>
      {/* pipe */}
      <path d="M10 108h280M10 172h280" stroke="#4d6982" strokeWidth="5" />
      <rect x="10" y="111" width="280" height="58" fill="#0a1624" />
      {known && (
        <>
          <rect x="10" y="111" width="120" height="58" fill="#3b8cff" opacity="0.4" />
          <rect x="130" y="111" width="160" height="58" fill="#3b8cff" opacity={0.4 * Math.sin((angle * Math.PI) / 180)} />
          {angle > 3 && [122, 140, 158].map((y, i) => (
            <path key={y} d={`M14 ${y}H286`} className="flow" stroke="#9cc6ff" strokeWidth="3.5"
              style={{ animationDuration: `${1.7 - angle / 75}s`, animationDelay: `${-i * 0.23}s` }} />
          ))}
        </>
      )}
      {/* disc: across the pipe when closed, along it when open */}
      <g transform={`rotate(${angle} 130 140)`}>
        <rect x="126" y="112" width="8" height="56" rx="3" fill={known ? '#dce8f2' : '#4d6982'} />
      </g>
      <circle cx="130" cy="140" r="5" fill="#07101b" stroke="#8ba3b8" strokeWidth="2" />
      {/* scale */}
      {Array.from({ length: 10 }, (_, i) => i * 10).map((a) => (
        <path key={a} d={`M${point(a, a % 30 ? 108 : 104)}L${point(a, 114)}`} stroke={a % 30 ? '#35536f' : '#8ba3b8'} strokeWidth="2" />
      ))}
      <path d={`M${point(0, 120)}A120 120 0 0 1 ${point(90, 120)}`} fill="none" stroke="#20364b" strokeWidth="4" />
      {known && angle > 0.5 && <path d={`M${point(0, 120)}A120 120 0 0 1 ${point(angle, 120)}`} fill="none" stroke="#35c9e8" strokeWidth="4" />}
      <text x="292" y="52" textAnchor="end" className="num" fontSize="44" fill="#dce8f2">{known ? `${Math.round(angle)}°` : '–'}</text>
      <text x="290" y="76" textAnchor="end" fontSize="15" fill="#8ba3b8">
        {!known ? 'unknown' : angle < 0.5 ? 'closed' : angle > 89.5 ? 'fully open' : 'partly open'}
      </text>
    </svg>
  )
}

/** The three kinds of position, never mixed up. */
export function PositionReadout() {
  const d = useStore((s) => s.snapshot?.device)
  const rows: [string, string, string][] = [
    ['Commanded', degrees(d?.requested), 'the last angle this platform asked for'],
    [d?.mode === 'live' ? 'Acknowledged' : 'Acknowledged (virtual device)', degrees(d?.acknowledged), 'the target the device confirmed'],
    ['Measured', 'not available', 'the hardware has no position sensor'],
  ]
  return (
    <dl className="divide-y divide-line">
      {rows.map(([name, value, hint]) => (
        <div key={name} className="flex items-baseline justify-between gap-3 py-2">
          <dt>{name}<span className="block text-[0.85rem] text-dim">{hint}</span></dt>
          <dd className={`num shrink-0 ${name === 'Measured' ? 'text-[0.95rem] text-dim' : 'text-xl'}`}>{value}</dd>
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

export function ValveControls() {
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
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <Button className="min-h-12 text-lg" disabled={off || limit < 90} onClick={() => send('OPEN')}>Open</Button>
        <Button className="min-h-12 text-lg" disabled={off} onClick={() => send('CLOSE')}>Close</Button>
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="angle" className="font-medium">Angle</label>
          <output htmlFor="angle" className="num text-xl">{angle}°</output>
        </div>
        <input id="angle" type="range" min={0} max={90} value={angle} disabled={off} className="fader"
          style={{ '--fill': `${(angle / 90) * 100}%` } as React.CSSProperties} onChange={(e) => setAngle(Number(e.target.value))} />
        <div className="flex justify-between text-[0.85rem] text-dim"><span>0° closed</span><span>90° open</span></div>
        <Button tone="primary" className="mt-3 w-full" busy={busy} disabled={off || angle > limit} onClick={() => send(`ANGLE ${angle}`)}>Move to {angle}°</Button>
        {limit < 90 && <p className="mt-2 text-[0.9rem] text-dim">Operators may open the valve to {limit}° at most.</p>}
      </div>
      {blocked && <Note tone="warn">{blocked}</Note>}
      {error && <Note tone="bad">{error}</Note>}
      {result && !error && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Outcome accepted={result.accepted} />
          <span className="num">{result.command}</span>
          <span className="text-dim">{result.accepted ? result.reason : `${result.layer}: ${result.reason}`}</span>
        </div>
      )}
    </div>
  )
}
