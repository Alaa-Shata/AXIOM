import { AnimatePresence, motion } from 'framer-motion'
import { CheckCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { EventFeed } from '../components/events'
import { Button, dateTime, Empty, Loading, Note, Panel, SeverityTag, useAction, useLoad } from '../components/ui'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import type { Alert, Rule, Severity } from '../lib/types'

const EXPLAIN = {
  normal: 'No unusual activity in the last five minutes.',
  elevated: 'Some operations were refused in the last five minutes.',
  high: 'Repeated or serious violations in the last five minutes.',
  critical: 'An attack pattern was detected, or the system is in lockdown.',
}
const FILL = { normal: 'bg-ok', elevated: 'bg-warn', high: 'bg-bad', critical: 'bg-bad' }
const INK = { normal: 'text-ok', elevated: 'text-warn', high: 'text-bad', critical: 'text-bad' }
const LEVELS = ['normal', 'elevated', 'high', 'critical'] as const
const EDGE: Record<Severity, string> = { info: 'border-edge bg-soot', low: 'border-dim bg-soot', medium: 'border-warn bg-soot', high: 'border-bad bg-soot', critical: 'border-bad bg-breach' }

export default function Threats() {
  const { snapshot, alerts, user } = useStore()
  const { busy, error, run } = useAction()
  const { level, score } = snapshot!.threat
  const reached = LEVELS.indexOf(level)
  const waiting = alerts.filter((a) => !a.acknowledged_by).length
  return (
    <div className="space-y-11">
      <section className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[minmax(18rem,auto)_1fr]">
        <div>
          <h2 className="font-sans text-[1.05rem] font-medium text-dim">Threat level</h2>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={level} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.25 }}
              className={`font-head text-[clamp(3.6rem,7vw,6rem)] font-semibold capitalize leading-[0.95] ${INK[level]}`}>{level}</motion.p>
          </AnimatePresence>
        </div>
        <div>
          <ol className="flex gap-1.5">
            {LEVELS.map((l, i) => (
              <li key={l} aria-current={l === level || undefined} className={`flex-1 capitalize ${l === level ? 'font-medium' : 'text-dim'}`}>
                <span aria-hidden className="mb-2 flex h-11 items-end"><span className={`w-full transition-colors duration-500 ${i <= reached ? FILL[level] : 'bg-raised'}`} style={{ height: `${(i + 1) * 25}%` }} /></span>{l}
              </li>
            ))}
          </ol>
          <p className="mt-4 max-w-[75ch]">{EXPLAIN[level]} <span className="text-dim">The score is <span className="num font-medium text-bone">{score}</span>: low counts 1, medium 3, high 8, critical 20.</span></p>
        </div>
      </section>

      <div className="grid gap-x-10 gap-y-10 xl:grid-cols-[1.35fr_1fr]">
        <div className="min-w-0 space-y-10">
          <Panel title="Alerts" kind="open" aside={<span className="text-dim">{waiting ? `${waiting} waiting` : 'None waiting'}</span>}>
            {error && <Note tone="bad" className="mb-3">{error}</Note>}
            {alerts.length ? (
              <ul className="space-y-2">
                {alerts.map((a: Alert) => (
                  <motion.li key={a.id} initial={{ opacity: 0, x: -18 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35 }}
                    className={`flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-l-[3px] px-4 py-3 transition-colors duration-500 ${a.acknowledged_by ? 'border-line' : EDGE[a.severity]}`}>
                    <div className="min-w-0 flex-1 basis-64">
                      <p className={`text-[1.08rem] font-medium ${a.acknowledged_by ? 'text-dim' : ''}`}>{a.title}</p>
                      <p className="break-words text-[#cdbb9f]">{a.detail}</p>
                      <time dateTime={a.ts} className="num text-dim">{dateTime(a.ts)}</time>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <SeverityTag level={a.severity} />
                      {a.acknowledged_by ? <span className="flex items-center gap-1.5 text-dim"><CheckCheck size={16} aria-hidden /><span>Seen by {a.acknowledged_by}</span></span>
                        : user?.role !== 'guest' && <Button busy={busy === String(a.id)} onClick={() => run(String(a.id), () => api('POST', `/alerts/${a.id}/acknowledge`))}>Acknowledge</Button>}
                    </div>
                  </motion.li>
                ))}
              </ul>
            ) : <Empty>No alerts. They appear when a detection rule is triggered.</Empty>}
          </Panel>
          <Panel title="Timeline" kind="open"><EventFeed limit={15} /></Panel>
        </div>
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
    <input type="number" aria-label={`${rules[name].title}: ${label}`} min={min} max={max} required disabled={!editable} className="field num w-20!"
      value={rules[name][key] || ''} onChange={(e) => change(name, { [key]: Number(e.target.value) })} />
  )
  return (
    <Panel title="Detection rules" className="self-start">
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <ul className="divide-y divide-line">
          {Object.entries(rules).map(([name, r]) => (
            <li key={name} className="space-y-3 py-4 first:pt-0">
              <div className="flex items-center justify-between gap-2"><span className={`text-[1.05rem] font-medium ${r.enabled ? '' : 'text-dim'}`}>{r.title}</span><SeverityTag level={r.severity} /></div>
              <div className="flex flex-wrap items-center gap-2 text-dim">
                {number(name, 'threshold', 1, 100, 'threshold')} {r.distinct ? 'kinds of offence' : 'events'} in {number(name, 'window_s', 5, 3600, 'time window in seconds')} seconds
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                <label className="flex items-center gap-2"><input type="checkbox" className="size-[1.15rem] accent-gold" disabled={!editable} checked={r.enabled} onChange={(e) => change(name, { enabled: e.target.checked })} />Active</label>
                <label className="flex items-center gap-2"><input type="checkbox" className="size-[1.15rem] accent-gold" disabled={!editable} checked={r.lockdown} onChange={(e) => change(name, { lockdown: e.target.checked })} />Starts lockdown</label>
              </div>
            </li>
          ))}
        </ul>
        {error && <Note tone="bad" className="my-3">{error}</Note>}
        {editable ? <div className="mt-3 flex items-center gap-3"><Button type="submit" tone="primary" busy={!!busy}>Save rules</Button>{saved && <span role="status" className="text-ok">Saved</span>}</div>
          : <p className="text-dim">Only administrators can change these rules.</p>}
      </form>
    </Panel>
  )
}
