import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Comparison } from '../components/comparison'
import { Empty, Loading, Note, Panel, useLoad } from '../components/ui'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import type { Analytics as Data, Severity } from '../lib/types'

// Checked with the palette validator on #0d1926; the legend and the gaps back up the colours.
const ACCEPTED = '#2fae86'
const REJECTED = '#e5484d'
const THREATS = '#1fa3c4'
const SEVERITY: Record<Severity, string> = { info: '#6f879c', low: '#1fa3c4', medium: '#c98500', high: '#e5484d', critical: '#e5484d' }
const RANGES = [['1', 'Last hour'], ['24', 'Last 24 hours'], ['168', 'Last 7 days']] as const

const ATTACK: Record<string, string> = {
  unauthorized: 'Unauthorized access', brute_force: 'Password brute force', invalid_command: 'Invalid commands', out_of_range: 'Out-of-range commands',
  privilege: 'Privilege violation', tampering: 'Command tampering', replay: 'Replay attack', malformed: 'Malformed messages',
}

export default function Analytics() {
  const [hours, setHours] = useState('24')
  const latest = useStore((s) => s.events[0]?.id)
  const { data, error } = useLoad(() => api<Data>('GET', `/analytics?hours=${hours}`), [hours, latest])
  if (!data) return error ? <Note tone="bad">{error}</Note> : <Loading />

  const label = (t: string) => hours === '168'
    ? new Date(t).toLocaleDateString([], { weekday: 'short', hour: '2-digit', hour12: false })
    : new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  const timeline = data.timeline.map((p) => ({ ...p, label: label(p.t) }))
  const total = data.commands.accepted + data.commands.rejected
  const attempts = data.logins.success + data.logins.failed + data.logins.blocked

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Time range" className="flex flex-wrap items-center gap-2">
        {RANGES.map(([h, name]) => (
          <button key={h} aria-pressed={hours === h} onClick={() => setHours(h)} className="rounded-[3px] border border-[#35536f] px-3 py-1.5 text-dim aria-pressed:border-cyan aria-pressed:bg-raised aria-pressed:text-ink">{name}</button>
        ))}
        <span className="text-dim">{data.events} events in this range</span>
      </div>
      {error && <Note tone="bad">{error}</Note>}
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Valve commands over time" aside={<Legend items={[['Accepted', ACCEPTED], ['Rejected', REJECTED]]} />}>
          {total ? <Timeline data={timeline} series={[['accepted', 'Accepted', ACCEPTED], ['rejected', 'Rejected', REJECTED]]} /> : <Empty>No commands in this range.</Empty>}
          <p className="text-dim">{total ? `${data.commands.accepted} accepted and ${data.commands.rejected} rejected, ${Math.round((100 * data.commands.rejected) / total)}% refused.` : ''}</p>
        </Panel>
        <Panel title="Violations over time">
          {data.offences.length ? <Timeline data={timeline} series={[['threats', 'Violations', THREATS]]} /> : <Empty>No violations in this range.</Empty>}
          <p className="text-dim">Failed logins, refused access, rejected commands, tampering and replays on the main system.</p>
        </Panel>
        <Panel title="Kinds of violation">
          {data.offences.length ? <Rows rows={data.offences.map((o) => ({ name: o.label, parts: [[o.count, THREATS]] }))} /> : <Empty>No violations in this range.</Empty>}
        </Panel>
        <Panel title="Events by severity">
          <Rows rows={(Object.entries(data.severity) as [Severity, number][]).reverse().map(([k, n]) => ({ name: k, parts: [[n, SEVERITY[k]]] }))} />
        </Panel>
        <Panel title="Login attempts">
          {attempts ? <Rows rows={[
            { name: 'successful', parts: [[data.logins.success, ACCEPTED]] },
            { name: 'wrong credentials', parts: [[data.logins.failed, REJECTED]] },
            { name: 'refused while locked', parts: [[data.logins.blocked, REJECTED]] },
          ]} /> : <Empty>No login attempts in this range.</Empty>}
        </Panel>
        <Panel title="Attack tests" aside={<Legend items={[['Stopped', ACCEPTED], ['Got through', REJECTED]]} />}>
          {data.attacks.length ? <Rows rows={data.attacks.map((a) => ({ name: ATTACK[a.attack] ?? a.attack, parts: [[a.blocked, ACCEPTED], [a.got_through, REJECTED]] }))} /> : <Empty>No attack tests in this range.</Empty>}
          <p className="mt-3 text-[0.9rem] text-dim">Single hostile attempts from the attack simulation, all versions together.</p>
        </Panel>
      </div>
      <Panel title="V1, V2 and V3 compared">
        {data.comparison ? <Comparison data={data.comparison} /> : <Empty>Run all attacks on the attack simulation page to fill this table.</Empty>}
      </Panel>
    </div>
  )
}

const Legend = ({ items }: { items: [string, string][] }) => (
  <ul className="flex gap-4 text-[0.9rem]">{items.map(([name, color]) => <li key={name} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px]" style={{ background: color }} />{name}</li>)}</ul>
)

function Timeline({ data, series }: { data: object[]; series: [string, string, string][] }) {
  return (
    <div className="h-56">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: -22, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="#20364b" />
          <XAxis dataKey="label" tick={{ fill: '#8ba3b8', fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#35536f' }} minTickGap={28} />
          <YAxis allowDecimals={false} tick={{ fill: '#8ba3b8', fontSize: 12 }} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: '#dce8f214' }} contentStyle={{ background: '#142537', border: '1px solid #35536f', borderRadius: 4 }} itemStyle={{ color: '#dce8f2' }} labelStyle={{ color: '#8ba3b8' }} />
          {series.map(([key, name, color], i) => (
            <Bar key={key} dataKey={key} name={name} stackId="a" fill={color} stroke="#0d1926" strokeWidth={2} maxBarSize={26} isAnimationActive={false} radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Horizontal bars with the number written out, so nothing depends on colour or hovering. */
function Rows({ rows }: { rows: { name: string; parts: [number, string][] }[] }) {
  const sum = (parts: [number, string][]) => parts.reduce((n, [v]) => n + v, 0)
  const max = Math.max(1, ...rows.map((r) => sum(r.parts)))
  return (
    <table className="w-full">
      <tbody>
        {rows.map((r) => (
          <tr key={r.name}>
            <th scope="row" className="w-44 py-1.5 pr-3 text-left font-normal first-letter:uppercase">{r.name}</th>
            <td><div className="flex h-4 gap-0.5">{r.parts.map(([v, color], i) => v > 0 && <span key={i} title={String(v)} className="rounded-[3px]" style={{ width: `${(v / max) * 100}%`, minWidth: 3, background: color }} />)}</div></td>
            <td className="num w-20 pl-3 text-right">{r.parts.map(([v]) => v).join(' / ')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
