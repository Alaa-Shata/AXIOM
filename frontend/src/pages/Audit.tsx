import { ShieldCheck, ShieldX } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { categoryName, sourceName } from '../components/events'
import { Button, dateTime, Empty, Loading, Note, Panel, SeverityTag, useAction } from '../components/ui'
import { api, message } from '../lib/api'
import { useStore } from '../lib/store'
import type { AuditEvent } from '../lib/types'

interface Verdict { intact: boolean; checked: number; message: string }
const BLANK = { search: '', category: '', severity: '', source: '', result: '', actor: '' }
const PAGE = 100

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
    <div className="space-y-4">
      <Panel title="Log integrity" aside={<Button busy={busy === 'verify'} onClick={() => run('verify', async () => setVerdict(await api('GET', '/audit/verify')))}>Verify the log</Button>}>
        {verdict ? (
          <p role="status" className={`flex items-center gap-2 ${verdict.intact ? 'text-ok' : 'text-bad'}`}>
            {verdict.intact ? <ShieldCheck aria-hidden /> : <ShieldX aria-hidden />}{verdict.message}
          </p>
        ) : <p className="text-dim">Each event is sealed with a keyed hash that includes the event before it. Verifying recalculates the whole chain, so a changed, removed or reordered event shows up.</p>}
      </Panel>
      <Panel title="Events" aside={admin && (
        <div className="flex gap-2">{['csv', 'json'].map((kind) => (
          <a key={kind} download href={`/api/audit/export/${kind}?${query(filter)}`} className="rounded-[3px] border border-[#35536f] px-3 py-1.5 hover:bg-raised">Export {kind.toUpperCase()}</a>
        ))}</div>
      )}>
        <div className="mb-4 flex flex-wrap gap-2">
          <input type="search" aria-label="Search events" placeholder="Search user, command or reason" className="field w-72! max-w-full" value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
          {select('category', 'Category', categories, categoryName)}
          {select('severity', 'Severity', ['info', 'low', 'medium', 'high', 'critical'])}
          {select('result', 'Result', ['ok', 'accepted', 'rejected', 'error'])}
          {select('source', 'Source', ['simulation', 'live', 'sandbox', 'live-test', 'system'], sourceName)}
          {filter.actor && <Button onClick={() => setFilter({ ...filter, actor: '' })}>Show all users, not only {filter.actor}</Button>}
        </div>
        {(error || loadError) && <Note tone="bad" className="mb-3">{error || loadError}</Note>}
        {!events ? !loadError && <Loading /> : !events.length ? <Empty>No events match these filters.</Empty> : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[62rem] text-left text-[0.93rem]">
              <thead className="text-dim"><tr>{['Time', 'User', 'Category', 'Command', 'Result', 'Reason', 'Severity', 'Source'].map((h) => <th key={h} className="pb-2 pr-3 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {events.map((e) => (
                  <Fragment key={e.id}>
                    <tr className="align-top">
                      <td className="num whitespace-nowrap py-2 pr-3 text-[0.85rem]">
                        <button className="text-left text-cyan underline-offset-4 hover:underline" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>{dateTime(e.ts)}</button>
                      </td>
                      <td className="py-2 pr-3">{e.actor}</td>
                      <td className="py-2 pr-3">{categoryName(e.category)}</td>
                      <td className="num max-w-60 break-words py-2 pr-3 text-[0.88rem]">{e.command}</td>
                      <td className={`py-2 pr-3 ${e.result === 'rejected' || e.result === 'error' ? 'text-bad' : e.result === 'accepted' ? 'text-ok' : 'text-dim'}`}>{e.result}</td>
                      <td className="max-w-72 break-words py-2 pr-3">{e.reason}</td>
                      <td className="py-2 pr-3"><SeverityTag level={e.severity} /></td>
                      <td className="py-2">{sourceName(e.source)}</td>
                    </tr>
                    {open === e.id && (
                      <tr className="border-t-0!"><td colSpan={8} className="pb-3">
                        <dl className="num grid gap-x-4 gap-y-1 rounded-[3px] bg-raised/60 p-3 text-[0.85rem] sm:grid-cols-[auto_1fr]">
                          <dt className="text-dim">event</dt><dd>{e.id}</dd>
                          {e.layer && <><dt className="text-dim">layer</dt><dd>{e.layer}</dd></>}
                          {Object.entries(e.detail).map(([k, v]) => <Fragment key={k}><dt className="text-dim">{k}</dt><dd className="break-all">{String(v)}</dd></Fragment>)}
                          <dt className="text-dim">hash</dt><dd className="break-all">{e.hash}</dd>
                        </dl>
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more && <Button className="mt-4" busy={busy === 'more'} onClick={older}>Show older events</Button>}
      </Panel>
    </div>
  )
}
