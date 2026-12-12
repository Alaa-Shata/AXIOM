import { api } from '../lib/api'
import { useIndicators } from '../lib/indicators'
import { useStore } from '../lib/store'
import type { Analytics } from '../lib/types'
import { Chain, type LinkState } from '../components/chain'
import { EventFeed } from '../components/events'
import { Empty, Panel, SeverityTag, time, useLoad } from '../components/ui'
import { PositionReadout, ValveGauge } from '../components/valve'

const ACCESS = { 1: 'No login needed in V1', 2: 'Login and roles enforced', 3: 'Login and roles enforced' }
const CABLE = { 1: 'Plain text', 2: 'Plain text', 3: 'HMAC-SHA256, replay protected' }

export default function CommandCenter() {
  const { snapshot, alerts, events } = useStore()
  const { device, lockdown } = snapshot!
  const light = useIndicators()
  // The newest event id changes whenever the figures could have changed.
  const hour = useLoad(() => api<Analytics>('GET', '/analytics?hours=1'), [events[0]?.id])
  const up = device.status === 'connected'
  const simulated = device.mode === 'simulation'
  const open = alerts.filter((a) => !a.acknowledged_by)
  const on = (good: boolean): LinkState => (up ? (good ? 'ok' : 'idle') : 'off')

  return (
    <div className="space-y-4">
      <Panel title="Command path">
        <Chain label="Command path and its protection" links={[
          { name: 'Access control', state: device.version >= 2 || !simulated ? 'ok' : 'idle', note: simulated ? ACCESS[device.version] : ACCESS[3] },
          { name: 'Lockdown gate', state: lockdown.active ? 'blocked' : 'ok', note: lockdown.active ? 'Control refused' : 'Open' },
          { name: simulated ? 'Virtual serial link' : 'Serial link', state: on(device.version === 3), note: up ? CABLE[device.version] : 'No connection' },
          { name: simulated ? 'Virtual Arduino' : 'Arduino UNO', state: on(true), note: up ? `Firmware ${device.firmware}` : 'Not answering' },
          { name: 'Valve servo', state: up && device.acknowledged !== null ? 'ok' : 'off', note: device.acknowledged === null ? 'Unknown' : `Target ${device.acknowledged}° acknowledged` },
        ]} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-[1.1fr_1fr_1.25fr]">
        <Panel title="Valve" aside={<a href="#valve" className="text-cyan underline-offset-4 hover:underline">Control the valve</a>}>
          <ValveGauge />
          <PositionReadout />
        </Panel>
        <div className="space-y-4">
          <Panel title="Last hour">
            {hour.data ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                {([['Commands accepted', hour.data.commands.accepted], ['Commands rejected', hour.data.commands.rejected],
                  ['Failed logins', hour.data.logins.failed + hour.data.logins.blocked], ['Open alerts', open.length]] as const).map(([k, v]) => (
                  <div key={k}><dt className="text-[0.9rem] text-dim">{k}</dt><dd className="font-head text-3xl font-semibold">{v}</dd></div>
                ))}
              </dl>
            ) : <Empty>{hour.error || 'Loading…'}</Empty>}
          </Panel>
          <Panel title="Device signals">
            <ul className="grid grid-cols-3 gap-2 text-center text-[0.9rem]">
              {([['Green LED', light.green, '#36c596'], ['Red LED', light.red, '#f8696d'], ['Buzzer', light.buzzer, '#f0a92e']] as const).map(([name, lit, color]) => (
                <li key={name}>
                  <span className="mx-auto mb-1.5 block size-7 rounded-full border-2 transition-all duration-100" style={{ borderColor: color, background: lit ? color : 'transparent', boxShadow: lit ? `0 0 18px ${color}` : 'none' }} />
                  {name}<span className="block text-dim">{up ? (lit ? 'on' : 'off') : 'unknown'}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[0.85rem] text-dim">Worked out from the device's replies, not measured.</p>
          </Panel>
          <Panel title="Alerts" aside={<a href="#threats" className="text-cyan underline-offset-4 hover:underline">All alerts</a>}>
            {open.length ? (
              <ul className="space-y-3">
                {open.slice(0, 4).map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-2"><span>{a.title}<time className="num block text-[0.85rem] text-dim">{time(a.ts)}</time></span><SeverityTag level={a.severity} /></li>
                ))}
              </ul>
            ) : <Empty>No open alerts.</Empty>}
          </Panel>
        </div>
        <Panel title="Security events" className="lg:max-xl:col-span-2"><EventFeed /></Panel>
      </div>
    </div>
  )
}
