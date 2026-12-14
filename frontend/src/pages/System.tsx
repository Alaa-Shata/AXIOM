import { useEffect, useRef, useState } from 'react'
import { Button, Empty, Field, Note, Panel, PasswordDialog, Tag, time, useAction, useLoad } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { useStore } from '../lib/store'
import type { SerialLine, Snapshot, Version } from '../lib/types'

const VERSIONS: [Version, string, string][] = [
  [1, 'Basic protection', 'Strict command checks and safety limits. Anyone who reaches the platform can move the valve.'],
  [2, 'Access control', 'Adds logins, roles, lockout and alerts. Commands on the serial cable are still plain text.'],
  [3, 'Advanced security', 'Adds signed commands, replay protection and a lockdown that survives a restart.'],
]

export default function System() {
  const { snapshot, setSnapshot } = useStore()
  const { device } = snapshot!
  const { busy, error, run } = useAction()
  const [lowering, setLowering] = useState<Version | null>(null)
  const changeVersion = async (version: Version, password?: string) => setSnapshot(await api<Snapshot>('POST', '/version', { version, password }))

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="min-w-0 space-y-4">
        <Connection />
        <Panel title="Security version">
          {device.mode === 'live' && <Note className="mb-3">In live mode the firmware on the board decides the version. Upload another sketch to change it.</Note>}
          {error && <Note tone="bad" className="mb-3">{error}</Note>}
          <ul className="space-y-2">
            {VERSIONS.map(([v, name, text]) => {
              const active = device.version === v
              return (
                <li key={v} className={`flex items-center gap-4 rounded-[4px] border p-3 ${active ? 'border-cyan bg-raised' : 'border-line'}`}>
                  <span className={`font-head text-3xl font-semibold ${active ? 'text-cyan' : 'text-dim'}`}>V{v}</span>
                  <div className="min-w-0 flex-1"><p className="font-medium">{name}</p><p className="text-[0.92rem] text-dim">{text}</p></div>
                  {active ? <Tag className="border-cyan/50 text-cyan">Active</Tag>
                    : <Button disabled={device.mode === 'live'} busy={busy === `v${v}`} onClick={() => (v < device.version ? setLowering(v) : run(`v${v}`, () => changeVersion(v)))}>Use V{v}</Button>}
                </li>
              )
            })}
          </ul>
        </Panel>
        <Limits />
      </div>
      <SerialLog />
      {lowering && (
        <PasswordDialog title={`Lower protection to V${lowering}?`} confirm={`Use V${lowering}`} danger onClose={() => setLowering(null)} onConfirm={(p) => changeVersion(lowering, p)}>
          This applies to the simulation only and is recorded in the audit log.
        </PasswordDialog>
      )}
    </div>
  )
}

function Connection() {
  const { snapshot, setSnapshot } = useStore()
  const { device } = snapshot!
  const ports = useLoad(() => api<{ device: string; description: string; likely_arduino: boolean }[]>('GET', '/device/ports'))
  const [chosen, setChosen] = useState('')
  const [asking, setAsking] = useState<'needs_provisioning' | 'needs_demo_profile' | null>(null)
  const { busy, error, run } = useAction()
  const port = chosen || ports.data?.find((p) => p.likely_arduino)?.device || ports.data?.[0]?.device || ''
  const live = device.mode === 'live'

  const connect = async (extra = {}) => setSnapshot(await api<Snapshot>('POST', '/device/connect', { port, ...extra }))
  const tryConnect = () => run('connect', async () => {
    try {
      await connect()
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'needs_provisioning' || e.code === 'needs_demo_profile')) setAsking(e.code)
      else throw e
    }
  })
  const post = (path: string) => run(path, async () => setSnapshot(await api<Snapshot>('POST', path)))

  return (
    <Panel title="Device">
      <div className="mb-4 grid grid-cols-2 gap-2" role="group" aria-label="Operating mode">
        {([['Simulation', !live, 'Virtual Arduino, no hardware'], ['Live hardware', live, 'Real Arduino over USB']] as const).map(([name, on, text]) => (
          <div key={name} className={`rounded-[4px] border p-3 ${on ? 'border-cyan bg-raised' : 'border-line'}`}>
            <p className="font-medium">{name}{on && <span className="text-cyan"> (current)</span>}</p><p className="text-[0.9rem] text-dim">{text}</p>
          </div>
        ))}
      </div>
      <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1">
        <dt className="text-dim">State</dt><dd>{device.status}{device.error && `: ${device.error}`}</dd>
        <dt className="text-dim">Firmware</dt><dd className="num">{device.firmware ?? '–'}</dd>
        <dt className="text-dim">Device id</dt><dd className="num">{device.device_id ?? '–'}</dd>
      </dl>
      {live && <Button className="mb-4" busy={busy === '/device/simulation'} onClick={() => post('/device/simulation')}>Switch to simulation</Button>}
      <Field label="Serial port">
        <div className="flex gap-2">
          <select aria-label="Serial port" className="field" value={port} onChange={(e) => setChosen(e.target.value)} disabled={!ports.data?.length}>
            {ports.data?.length ? ports.data.map((p) => <option key={p.device} value={p.device}>{p.device}: {p.description}</option>) : <option value="">No serial ports found</option>}
          </select>
          <Button onClick={ports.reload}>Search</Button>
        </div>
      </Field>
      <div className="mt-3 flex gap-2">
        <Button tone="primary" disabled={!port} busy={busy === 'connect'} onClick={tryConnect}>{live && device.status === 'connected' ? 'Reconnect' : 'Connect hardware'}</Button>
        {live && device.status !== 'disconnected' && <Button busy={busy === '/device/disconnect'} onClick={() => post('/device/disconnect')}>Disconnect</Button>}
      </div>
      {!ports.data?.length && !ports.error && <p className="mt-3 text-[0.92rem] text-dim">Plug in the Arduino with its USB cable, then search again.</p>}
      {(error || ports.error) && <Note tone="bad" className="mt-3">{error || ports.error}</Note>}
      {asking === 'needs_provisioning' && (
        <PasswordDialog title="Give this board a key?" confirm="Create key and connect" onClose={() => setAsking(null)} onConfirm={(password) => connect({ provision: true, password })}>
          The board has no device key yet. AXIOM will create one and send it over the USB cable once. Do this only when you trust the cable and the computer.
        </PasswordDialog>
      )}
      {asking === 'needs_demo_profile' && (
        <PasswordDialog title="Connect with less protection?" confirm="Connect for demonstration" danger onClose={() => setAsking(null)} onConfirm={(password) => connect({ demo_profile: true, password })}>
          This board runs V1 or V2 firmware, so commands on the cable are not signed. Use it only to demonstrate the difference. A login is still required to move the valve.
        </PasswordDialog>
      )}
    </Panel>
  )
}

function Limits() {
  const { snapshot, setSnapshot } = useStore()
  const { device, operator_max } = snapshot!
  const [limit, setLimit] = useState(operator_max)
  const [us, setUs] = useState({ us_closed: 1000, us_open: 2000 })
  const [done, setDone] = useState('')
  const { busy, error, run } = useAction()
  const save = async (name: string, action: () => Promise<unknown>) => { setDone(''); if (await run(name, action)) setDone(name) }
  return (
    <Panel title="Limits and calibration">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void save('limit', async () => setSnapshot(await api('PUT', '/operator-limit', { operator_max: limit }))) }}>
        <Field label="Largest angle for operators"><input type="number" min={0} max={90} required className="field num w-28!" value={limit} onChange={(e) => setLimit(Number(e.target.value))} /></Field>
        <Button type="submit" busy={busy === 'limit'}>Save limit</Button>{done === 'limit' && <span role="status" className="pb-2 text-ok">Saved</span>}
      </form>
      <form className="mt-5 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void save('cal', () => api('POST', '/device/calibration', us)) }}>
        {([['us_closed', 'Pulse at 0° (µs)'], ['us_open', 'Pulse at 90° (µs)']] as const).map(([k, label]) => (
          <Field key={k} label={label}><input type="number" min={1000} max={2000} required className="field num w-28!" value={us[k]} onChange={(e) => setUs({ ...us, [k]: Number(e.target.value) })} /></Field>
        ))}
        <Button type="submit" disabled={device.version !== 3 || device.status !== 'connected'} busy={busy === 'cal'}>Calibrate servo</Button>{done === 'cal' && <span role="status" className="pb-2 text-ok">Stored on the device</span>}
      </form>
      <p className="mt-2 text-[0.9rem] text-dim">The tested range is 1000 to 2000 µs, and the device refuses anything outside it. The fields start at the tested values, not at what the device has stored. {device.version !== 3 && 'V1 and V2 are calibrated in the sketch.'}</p>
      {error && <Note tone="bad" className="mt-3">{error}</Note>}
    </Panel>
  )
}

const ARROW = { tx: '→', rx: '←', sys: '!' }
const MEANING = { tx: 'sent', rx: 'received', sys: 'platform' }

function SerialLog() {
  const serial = useStore((s) => s.serial)
  const [paused, setPaused] = useState<SerialLine[] | null>(null)
  const lines = paused ?? serial
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!paused) box.current?.scrollTo({ top: box.current.scrollHeight }) }, [serial, paused])
  return (
    <Panel title="Serial messages" aside={<Button onClick={() => setPaused(paused ? null : serial)}>{paused ? 'Continue' : 'Pause'}</Button>}>
      {lines.length ? (
        <div ref={box} tabIndex={0} role="log" aria-label="Serial messages" className="num h-[34rem] overflow-y-auto text-[0.83rem] leading-relaxed">
          {lines.map((l, i) => (
            <p key={`${l.ts}${i}`} className="grid grid-cols-[4.6rem_2.2rem_1fr]">
              <span className="text-dim">{time(l.ts)}</span>
              <span className={l.dir === 'tx' ? 'text-cyan' : l.dir === 'rx' ? 'text-ok' : 'text-warn'} aria-label={MEANING[l.dir]}>{ARROW[l.dir]}</span>
              <span className="break-all">{l.line}</span>
            </p>
          ))}
        </div>
      ) : <Empty>No messages yet.</Empty>}
      <p className="mt-3 text-[0.9rem] text-dim">→ sent to the device, ← received. Device keys are never shown.</p>
    </Panel>
  )
}
