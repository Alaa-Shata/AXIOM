import { motion } from 'framer-motion'
import { ChevronRight, Download, ShieldCheck, ShieldX } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { categoryName, sourceName } from '../components/events'
import { Button, dateTime, Empty, Loading, Note, Panel, SeverityTag, useAction } from '../components/ui'
import { api, message } from '../lib/api'
import { useStore } from '../lib/store'
import type { AuditEvent, Severity } from '../lib/types'

interface Verdict { intact: boolean; checked: number; message: string }
const BLANK = { search: '', category: '', severity: '', source: '', result: '', actor: '' }
const PAGE = 100
const MARK: Record<Severity, string> = { info: 'border-l-line', low: 'border-l-dim', medium: 'border-l-warn', high: 'border-l-bad', critical: 'border-l-bad' }

const query = (f: typeof BLANK, before?: number) =>
  new URLSearchParams(Object.entries({ ...f, before: before ? String(before) : '' }).filter(([, v]) => v)).toString()

export default function Audit() {
  const admin = useStore((s) => s.user?.role === 'admin')
  const [filter, setFilter] = useState(() => ({ ...BLANK, actor: new URLSearchParams(location.hash.split('?')[1]).get('actor') ?? '' }))
  const [events, setEvents] = useState<AuditEvent[] | null>(null)
  const [categories, setCategories] = useState<string[]>([])
  const [more, setMore] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  const { busy, error, run } = useAction()

  const fetchPage = (before?: number) => api<{ events: AuditEvent[]; categories: string[] }>('GET', `/audit?${query(filter, before)}`)
  useEffect(() => {
    let current = true
    const timer = setTimeout(() => fetchPage().then(
      (r) => { if (current) { setEvents(r.events); setCategories(r.categories); setMore(r.events.length === PAGE); setLoadError('') } },
      (e) => current && setLoadError(message(e)),
    ), 250) // wait for typing to pause
    return () => { current = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter])
  const older = () => run('more', async () => {
    const r = await fetchPage(events!.at(-1)!.id)
    setEvents([...events!, ...r.events])
    setMore(r.events.length === PAGE)
  })

  const select = (key: 'category' | 'severity' | 'source' | 'result', label: string, options: string[], name = (v: string) => v) => (
    <select aria-label={label} className="field w-auto!" value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}>
      <option value="">{label}: all</option>{options.map((o) => <option key={o} value={o}>{name(o)}</option>)}
    </select>
  )

  return (
    <div className="space-y-10">
      <section className={`flex flex-wrap items-center gap-x-6 gap-y-4 border-l-[3px] px-5 py-4 transition-colors duration-500 ${verdict ? (verdict.intact ? 'border-ok bg-soot' : 'border-bad bg-breach') : 'border-gold bg-soot'}`}>
        <div className="min-w-0 flex-1 basis-80">
          <h2 className="text-[1.45rem]">Log integrity</h2>
          {verdict ? (
            <motion.p role="status" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className={`mt-1.5 flex items-center gap-2 text-[1.08rem] font-medium ${verdict.intact ? 'text-ok' : 'text-bad'}`}>
              {verdict.intact ? <ShieldCheck aria-hidden className="shrink-0" /> : <ShieldX aria-hidden className="shrink-0" />}{verdict.message}
            </motion.p>
          ) : <p className="mt-1.5 max-w-[80ch] text-dim">Each event is sealed with a keyed hash that includes the event before it. Verifying recalculates the whole chain, so a changed, removed or reordered event shows up.</p>}
        </div>
        <Button tone={verdict ? 'quiet' : 'primary'} busy={busy === 'verify'} onClick={() => run('verify', async () => setVerdict(await api('GET', '/audit/verify')))}>Verify the log</Button>
      </section>
      <Panel title="Events" kind="open" aside={admin && (
        <div className="flex gap-2">{['csv', 'json'].map((kind) => (
          <a key={kind} download href={`/api/audit/export/${kind}?${query(filter)}`} className="flex min-h-10 items-center gap-2 rounded-[2px] border border-edge px-4 transition-colors hover:border-gold hover:bg-raised"><Download size={16} aria-hidden />Export {kind.toUpperCase()}</a>
        ))}</div>
      )}>
        <div className="mb-5 flex flex-wrap gap-2">
          <input type="search" aria-label="Search events" placeholder="Search user, command or reason" className="field w-80! max-w-full" value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
          {select('category', 'Category', categories, categoryName)}
          {select('severity', 'Severity', ['info', 'low', 'medium', 'high', 'critical'])}
          {select('result', 'Result', ['ok', 'accepted', 'rejected', 'error'])}
          {select('source', 'Source', ['simulation', 'live', 'sandbox', 'live-test', 'system'], sourceName)}
          {filter.actor && <Button onClick={() => setFilter({ ...filter, actor: '' })}>Show all users, not only {filter.actor}</Button>}
        </div>
        {(error || loadError) && <Note tone="bad" className="mb-3">{error || loadError}</Note>}
        {!events ? !loadError && <Loading /> : !events.length ? <Empty>No events match these filters.</Empty> : (
          <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Table of events">
            <table className="w-full min-w-[60rem] text-left">
              <thead className="text-dim"><tr>{['Time', 'User', 'Category', 'Command', 'Result', 'Reason', 'Severity', 'Source'].map((h) => <th key={h} className="pb-2.5 pr-4 font-medium first:pl-8">{h}</th>)}</tr></thead>
              <tbody>
                {events.map((e) => {
                  const shown = open === e.id
                  return (
                    <Fragment key={e.id}>
                      <tr className={`border-t border-line align-top transition-colors hover:bg-soot ${shown ? 'bg-soot' : ''}`}>
                        <td className={`num whitespace-nowrap border-l-[3px] py-2.5 pl-2.5 pr-4 ${MARK[e.severity]}`}>
                          <button className="link flex items-center gap-1.5 text-left" aria-expanded={shown} onClick={() => setOpen(shown ? null : e.id)}><ChevronRight size={15} aria-hidden className={`transition-transform ${shown ? 'rotate-90' : ''}`} />{dateTime(e.ts)}</button>
                        </td>
                        <td className="py-2.5 pr-4">{e.actor}</td>
                        <td className="py-2.5 pr-4 font-medium">{categoryName(e.category)}</td>
                        <td className="code max-w-60 break-words py-2.5 pr-4">{e.command}</td>
                        <td className={`py-2.5 pr-4 ${e.result === 'rejected' || e.result === 'error' ? 'text-bad' : e.result === 'accepted' ? 'text-ok' : 'text-dim'}`}>{e.result}</td>
                        <td className="max-w-72 break-words py-2.5 pr-4">{e.reason}</td>
                        <td className="py-2.5 pr-4"><SeverityTag level={e.severity} /></td>
                        <td className="py-2.5">{sourceName(e.source)}</td>
                      </tr>
                      {shown && (
                        <tr className="bg-soot"><td colSpan={8} className={`border-l-[3px] pb-4 pl-8 pr-4 ${MARK[e.severity]}`}>
                          <motion.dl initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="grid gap-x-5 gap-y-1 border-t border-line pt-3 sm:grid-cols-[auto_1fr]">
                            <dt className="text-dim">event</dt><dd className="code">{e.id}</dd>
                            {e.layer && <><dt className="text-dim">layer</dt><dd>{e.layer}</dd></>}
                            {Object.entries(e.detail).map(([k, v]) => <Fragment key={k}><dt className="text-dim">{k}</dt><dd className="code break-all">{String(v)}</dd></Fragment>)}
                            <dt className="text-dim">hash</dt><dd className="code break-all">{e.hash}</dd>
                          </motion.dl>
                        </td></tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {more && <Button className="mt-5" busy={busy === 'more'} onClick={older}>Show older events</Button>}
      </Panel>
    </div>
  )
}
