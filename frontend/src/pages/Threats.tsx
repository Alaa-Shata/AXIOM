import { useEffect, useState } from 'react'
import { EventFeed } from '../components/events'
import { Button, dateTime, Empty, Loading, Note, Panel, SeverityTag, useAction, useLoad } from '../components/ui'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import type { Alert, Rule } from '../lib/types'

const EXPLAIN = {
  normal: 'No unusual activity in the last five minutes.',
  elevated: 'Some operations were refused in the last five minutes.',
  high: 'Repeated or serious violations in the last five minutes.',
  critical: 'An attack pattern was detected, or the system is in lockdown.',
}
const BAR = { normal: 'bg-ok', elevated: 'bg-warn', high: 'bg-bad', critical: 'bg-bad' }
const LEVELS = ['normal', 'elevated', 'high', 'critical'] as const

export default function Threats() {
  const { snapshot, alerts, user } = useStore()
  const { busy, error, run } = useAction()
  const { level, score } = snapshot!.threat
  const reached = LEVELS.indexOf(level)
  return (
    <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
      <div className="space-y-4">
        <Panel title="Threat level">
          <div className="flex gap-1" aria-hidden>{LEVELS.map((l, i) => <span key={l} className={`h-2.5 flex-1 rounded-[2px] transition-colors ${i <= reached ? BAR[level] : 'bg-raised'}`} />)}</div>
          <p className="mt-3 font-head text-3xl font-semibold capitalize">{level}</p>
          <p className="text-dim">{EXPLAIN[level]} Score <span className="num">{score}</span>: low counts 1, medium 3, high 8, critical 20.</p>
        </Panel>
        <Panel title="Alerts">
          {error && <Note tone="bad" className="mb-3">{error}</Note>}
          {alerts.length ? (
            <ul className="divide-y divide-line">
              {alerts.map((a: Alert) => (
                <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="font-medium">{a.title}</p>
                    <p className="break-words text-[0.92rem] text-dim">{a.detail}</p>
                    <p className="num text-[0.85rem] text-dim">{dateTime(a.ts)}</p>
                  </div>
                  <SeverityTag level={a.severity} />
                  {a.acknowledged_by ? <span className="text-[0.9rem] text-dim">Seen by {a.acknowledged_by}</span>
                    : user?.role !== 'guest' && <Button busy={busy === String(a.id)} onClick={() => run(String(a.id), () => api('POST', `/alerts/${a.id}/acknowledge`))}>Acknowledge</Button>}
                </li>
              ))}
            </ul>
          ) : <Empty>No alerts. They appear when a detection rule is triggered.</Empty>}
        </Panel>
        <Panel title="Timeline"><EventFeed limit={15} /></Panel>
      </div>
      <div className="space-y-4">
        <Rules editable={user?.role === 'admin'} />
      </div>
    </div>
  )
}

function Rules({ editable }: { editable: boolean }) {
  const loaded = useLoad(() => api<Record<string, Rule>>('GET', '/rules'))
  const [rules, setRules] = useState<Record<string, Rule> | null>(null)
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()
  useEffect(() => setRules(loaded.data), [loaded.data])
  if (!rules) return <Panel title="Detection rules">{loaded.error ? <Note tone="bad">{loaded.error}</Note> : <Loading />}</Panel>

  const change = (name: string, part: Partial<Rule>) => { setSaved(false); setRules({ ...rules, [name]: { ...rules[name], ...part } }) }
  const save = () => run('save', async () => {
    const body = Object.fromEntries(Object.entries(rules).map(([k, { threshold, window_s, lockdown, enabled }]) => [k, { threshold, window_s, lockdown, enabled }]))
    setRules(await api('PUT', '/rules', body))
    setSaved(true)
  })
  const number = (name: string, key: 'threshold' | 'window_s', min: number, max: number, label: string) => (
    <input type="number" aria-label={`${rules[name].title}: ${label}`} min={min} max={max} required disabled={!editable} className="field num w-20! py-1!"
      value={rules[name][key] || ''} onChange={(e) => change(name, { [key]: Number(e.target.value) })} />
  )
  return (
    <Panel title="Detection rules">
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <ul className="divide-y divide-line">
          {Object.entries(rules).map(([name, r]) => (
            <li key={name} className="space-y-2 py-3 first:pt-0">
              <div className="flex items-center justify-between gap-2"><span className="font-medium">{r.title}</span><SeverityTag level={r.severity} /></div>
              <div className="flex flex-wrap items-center gap-2 text-[0.92rem] text-dim">
                {number(name, 'threshold', 1, 100, 'threshold')} {r.distinct ? 'kinds of offence' : 'events'} in {number(name, 'window_s', 5, 3600, 'time window in seconds')} seconds
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.95rem]">
                <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-cyan" disabled={!editable} checked={r.enabled} onChange={(e) => change(name, { enabled: e.target.checked })} />Active</label>
                <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-cyan" disabled={!editable} checked={r.lockdown} onChange={(e) => change(name, { lockdown: e.target.checked })} />Starts lockdown</label>
              </div>
            </li>
          ))}
        </ul>
        {error && <Note tone="bad" className="my-3">{error}</Note>}
        {editable ? <div className="flex items-center gap-3"><Button type="submit" tone="primary" busy={!!busy}>Save rules</Button>{saved && <span role="status" className="text-ok">Saved</span>}</div>
          : <p className="text-[0.9rem] text-dim">Only administrators can change these rules.</p>}
      </form>
    </Panel>
  )
}
