import { useRef } from 'react'
import { api } from '../lib/api'
import { useIndicators } from '../lib/indicators'
import { useStore } from '../lib/store'
import type { Analytics } from '../lib/types'
import { Chain, type LinkState } from '../components/chain'
import { EventFeed } from '../components/events'
import { Count, Empty, Panel, SeverityTag, time, useLoad } from '../components/ui'
import { PositionReadout, ValveGauge } from '../components/valve'

const ACCESS = { 1: 'No login needed in V1', 2: 'Login and roles enforced', 3: 'Login and roles enforced' }
const CABLE = { 1: 'Plain text', 2: 'Plain text', 3: 'HMAC-SHA256, replay protected' }

export default function CommandCenter() {
  const { snapshot, alerts, events, deviceEvent } = useStore()
  const { device, lockdown } = snapshot!
  const light = useIndicators()
  const opened = useRef(performance.now())
  // The newest event id changes whenever the figures could have changed.
  const hour = useLoad(() => api<Analytics>('GET', '/analytics?hours=1'), [events[0]?.id])
  const up = device.status === 'connected'
  const simulated = device.mode === 'simulation'
  const open = alerts.filter((a) => !a.acknowledged_by)
  const on = (good: boolean): LinkState => (up ? (good ? 'ok' : 'idle') : 'off')
  // Only what the device itself carried out runs down the line.
  const carried = deviceEvent && deviceEvent.at > opened.current && (deviceEvent.kind === 'accepted' || deviceEvent.kind === 'lockdown')

  return (
    <div className="space-y-9">
      <Panel title="Command path" kind="open">
        <Chain label="Command path and its protection" pulse={carried ? deviceEvent.at : undefined} links={[
          { name: 'Access control', state: device.version >= 2 || !simulated ? 'ok' : 'idle', note: simulated ? ACCESS[device.version] : ACCESS[3] },
          { name: 'Lockdown gate', state: lockdown.active ? 'blocked' : 'ok', note: lockdown.active ? 'Control refused' : 'Open' },
          { name: simulated ? 'Virtual serial link' : 'Serial link', state: on(device.version === 3), note: up ? CABLE[device.version] : 'No connection' },
          { name: simulated ? 'Virtual Arduino' : 'Arduino UNO', state: on(true), note: up ? `Firmware ${device.firmware}` : 'Not answering' },
          { name: 'Valve servo', state: up && device.acknowledged !== null ? 'ok' : 'off', note: device.acknowledged === null ? 'Unknown' : `Target ${device.acknowledged}° acknowledged` },
        ]} />
      </Panel>

      <div className="grid gap-x-8 gap-y-9 xl:grid-cols-[1.55fr_1fr]">
        <Panel title="Valve" aside={<a href="#valve" className="link">Control the valve</a>}>
          <div className="mx-auto max-w-[44rem]"><ValveGauge /></div>
          <div className="mt-4"><PositionReadout wide /></div>
        </Panel>

        <div className="grid content-start gap-x-8 gap-y-9 md:grid-cols-2 xl:grid-cols-1">
          <Panel title="Last hour" kind="open">
            {hour.data ? (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-5">
                {([['Commands accepted', hour.data.commands.accepted, ''], ['Commands rejected', hour.data.commands.rejected, 'text-bad'],
                  ['Failed logins', hour.data.logins.failed + hour.data.logins.blocked, 'text-bad'], ['Open alerts', open.length, 'text-warn']] as const).map(([k, v, hot]) => (
                  <div key={k} className="flex flex-col-reverse"><dt className="mt-1 text-dim">{k}</dt><dd className={`fig text-[3.1rem] ${v ? hot : ''}`}><Count value={v} /></dd></div>
                ))}
              </dl>
            ) : <Empty>{hour.error || 'Loading…'}</Empty>}
          </Panel>
          <Panel title="Device signals" kind="open">
            <ul className="grid grid-cols-3 gap-3">
              {([['Green LED', light.green, '#3fbf8f'], ['Red LED', light.red, '#ff5a3c'], ['Buzzer', light.buzzer, '#f0a94a']] as const).map(([name, lit, color]) => (
                <li key={name} className="flex items-center gap-2.5 max-sm:flex-col max-sm:text-center">
                  <span aria-hidden className="block size-8 shrink-0 rounded-full border-[3px] border-edge transition-[background-color,box-shadow] duration-100" style={{ background: lit ? color : '#0d0a08', boxShadow: lit ? `0 0 20px ${color}` : 'inset 0 2px 5px #000' }} />
                  <span className="leading-tight">{name}<span className="block text-dim">{up ? (lit ? 'on' : 'off') : 'unknown'}</span></span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[0.93rem] text-dim">Worked out from the device's replies, not measured.</p>
          </Panel>
        </div>

        <Panel title="Security events" kind="open" aside={<a href="#threats" className="link">Threat detection</a>}><EventFeed limit={8} /></Panel>
        <Panel title="Open alerts" kind="open" aside={<a href="#threats" className="link">All alerts</a>}>
          {open.length ? (
            <ul>
              {open.slice(0, 6).map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-3 border-b border-line py-2.5 last:border-b-0"><span className="min-w-0"><span className="font-medium">{a.title}</span><time dateTime={a.ts} className="num block text-dim">{time(a.ts)}</time></span><SeverityTag level={a.severity} /></li>
              ))}
            </ul>
          ) : <Empty>Nothing is waiting for you. Alerts appear here when a detection rule is triggered.</Empty>}
        </Panel>
      </div>
    </div>
  )
}
