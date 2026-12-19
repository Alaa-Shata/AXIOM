import { useReducedMotion } from 'framer-motion'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Comparison } from '../components/comparison'
import { Count, Empty, Keys, Loading, Note, Panel, SeverityTag, useLoad } from '../components/ui'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import type { Analytics as Data, Severity } from '../lib/types'

// Both pairs pass the palette validator on #14100e and #1c1613; names, gaps and written numbers back up the colours.
const ACCEPTED = '#3f9c7c'
const REJECTED = '#d2553a'
const THREATS = '#c08a35'
const SEVERITY: Record<Severity, string> = { info: '#7a5a43', low: '#a08a6c', medium: '#c9803a', high: '#d2553a', critical: '#d2553a' }
const RANGES = [['1', 'Last hour'], ['24', 'Last 24 hours'], ['168', 'Last 7 days']] as const

const ATTACK: Record<string, string> = {
  unauthorized: 'Unauthorized access', brute_force: 'Password brute force', invalid_command: 'Invalid commands', out_of_range: 'Out-of-range commands',
  privilege: 'Privilege violation', tampering: 'Command tampering', replay: 'Replay attack', malformed: 'Malformed messages',
}

export default function Analytics() {
  const [hours, setHours] = useState<(typeof RANGES)[number][0]>('24')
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
    <div className="space-y-11">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Keys label="Time range" options={RANGES} value={hours} onChange={setHours} />
        <p className="text-dim"><span className="fig text-[1.9rem] text-bone"><Count value={data.events} /></span> events in this range</p>
      </div>
      {error && <Note tone="bad">{error}</Note>}
      <div className={`grid gap-x-12 gap-y-11 transition-opacity xl:grid-cols-[1.6fr_1fr] ${String(data.hours) === hours ? '' : 'opacity-50'}`}>
        <Panel title="Valve commands over time" aside={<Legend items={[['Accepted', ACCEPTED], ['Rejected', REJECTED]]} />}>
          {total ? <Timeline tall data={timeline} series={[['accepted', 'Accepted', ACCEPTED], ['rejected', 'Rejected', REJECTED]]} /> : <Empty>No commands in this range.</Empty>}
          {total > 0 && <p className="mt-2 text-dim">{data.commands.accepted} accepted and {data.commands.rejected} rejected, {Math.round((100 * data.commands.rejected) / total)}% refused.</p>}
        </Panel>
        <Panel title="Events by severity" kind="open">
          <Rows rows={(Object.entries(data.severity) as [Severity, number][]).reverse().map(([k, n]) => ({ name: k, tag: <SeverityTag level={k} />, parts: [['events', n, SEVERITY[k]]] }))} />
        </Panel>
        <Panel title="Violations over time" kind="open">
          {data.offences.length ? <Timeline data={timeline} series={[['threats', 'Violations', THREATS]]} /> : <Empty>No violations in this range.</Empty>}
          <p className="mt-2 text-dim">Failed logins, refused access, rejected commands, tampering and replays on the main system.</p>
        </Panel>
        <Panel title="Kinds of violation" kind="open">
          {data.offences.length ? <Rows rows={data.offences.map((o) => ({ name: o.label, parts: [['times', o.count, THREATS]] }))} /> : <Empty>No violations in this range.</Empty>}
        </Panel>
        <Panel title="Attack tests" kind="open" aside={<Legend items={[['Stopped', ACCEPTED], ['Got through', REJECTED]]} />}>
          {data.attacks.length ? <Rows rows={data.attacks.map((a) => ({ name: ATTACK[a.attack] ?? a.attack, parts: [['stopped', a.blocked, ACCEPTED], ['got through', a.got_through, REJECTED]] }))} /> : <Empty>No attack tests in this range.</Empty>}
          <p className="mt-3 text-dim">Single hostile attempts from the attack simulation, all versions together.</p>
        </Panel>
        <Panel title="Login attempts" kind="open">
          {attempts ? <Rows rows={[
            { name: 'Successful', parts: [['times', data.logins.success, ACCEPTED]] },
            { name: 'Wrong credentials', parts: [['times', data.logins.failed, REJECTED]] },
            { name: 'Refused while locked', parts: [['times', data.logins.blocked, REJECTED]] },
          ]} /> : <Empty>No login attempts in this range.</Empty>}
        </Panel>
      </div>
      <Panel title="V1, V2 and V3 compared" kind="open">
        {data.comparison ? <Comparison data={data.comparison} /> : <Empty>Run all attacks on the attack simulation page to fill this table.</Empty>}
      </Panel>
    </div>
  )
}

const Legend = ({ items }: { items: [string, string][] }) => (
  <ul className="flex flex-wrap gap-x-5">{items.map(([name, color]) => <li key={name} className="flex items-center gap-2"><span aria-hidden className="size-3 rounded-[1px]" style={{ background: color }} />{name}</li>)}</ul>
)

interface Hint { active?: boolean; label?: string | number; payload?: readonly { name?: string | number; value?: unknown; color?: string }[] }
/** Numbers first, names second; a short stroke keys each line to its bar. */
const Reading = ({ active, label, payload }: Hint) => active && payload?.length ? (
  <div className="rounded-[2px] border border-edge bg-smoke px-3.5 py-2.5 shadow-[0_8px_30px_#000a]">
    <p className="num mb-1 text-dim">{label}</p>
    {payload.map((p) => <p key={String(p.name)} className="flex items-center gap-2.5"><span className="h-[3px] w-4" style={{ background: p.color }} /><span className="num min-w-5 font-semibold">{String(p.value)}</span><span className="text-dim">{p.name}</span></p>)}
  </div>
) : null

function Timeline({ data, series, tall }: { data: object[]; series: [string, string, string][]; tall?: boolean }) {
  const reduced = useReducedMotion()
  const tick = { fill: '#b3a189', fontSize: 13 }
  return (
    <div className={tall ? 'h-72' : 'h-60'}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="#33251c" />
          <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: '#7a5a43' }} minTickGap={28} tickMargin={6} />
          <YAxis allowDecimals={false} tick={tick} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: '#c49a4a1f' }} content={(p) => <Reading {...(p as unknown as Hint)} />} isAnimationActive={false} />
          {series.map(([key, name, color], i) => (
            <Bar key={key} dataKey={key} name={name} stackId="a" fill={color} stroke={tall ? '#1c1613' : '#14100e'} strokeWidth={2} maxBarSize={24} isAnimationActive={!reduced} animationDuration={500} radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Horizontal bars with the number written out, so nothing depends on colour or hovering. */
function Rows({ rows }: { rows: { name: string; tag?: React.ReactNode; parts: [string, number, string][] }[] }) {
  const sum = (parts: [string, number, string][]) => parts.reduce((n, [, v]) => n + v, 0)
  const max = Math.max(1, ...rows.map((r) => sum(r.parts)))
  return (
    <table className="w-full">
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} className="group" title={`${r.name}: ${r.parts.map(([what, v]) => `${v} ${what}`).join(', ')}`}>
            <th scope="row" className="w-40 py-2 pr-4 text-left font-normal leading-tight sm:w-48">{r.tag ?? r.name}</th>
            <td><div className="flex h-[18px] gap-[2px] transition-[filter] group-hover:brightness-125">
              {r.parts.map(([what, v, color]) => v > 0 && <span key={what} className="transition-[width] duration-700 ease-iron last:rounded-r-[4px]" style={{ width: `${(v / max) * 100}%`, minWidth: 3, background: color }} />)}
            </div></td>
            <td className="num w-16 pl-3 text-right font-medium">{r.parts.map(([, v]) => v).join(' / ')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
