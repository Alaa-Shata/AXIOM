import { AnimatePresence, motion } from 'framer-motion'
import { useStore } from '../lib/store'
import { Empty, SeverityTag, time } from './ui'

const CATEGORY: Record<string, string> = {
  login_success: 'Logged in', login_failed: 'Login failed', login_blocked: 'Login blocked', logout: 'Logged out',
  command_accepted: 'Command accepted', command_rejected: 'Command rejected', access_denied: 'Access denied',
  integrity_failure: 'Integrity failure', replay: 'Replay detected', downgrade: 'Downgrade attempt', lockdown: 'Lockdown',
  device: 'Device', user_admin: 'User management', config: 'Settings', audit: 'Audit', attack_test: 'Attack test',
}
export const categoryName = (c: string) => CATEGORY[c] ?? c

const SOURCE: Record<string, string> = { simulation: 'Simulation', live: 'Live', sandbox: 'Sandbox', 'live-test': 'Hardware test', system: 'Platform' }
export const sourceName = (s: string) => SOURCE[s] ?? s

const MARK = { info: 'bg-edge', low: 'bg-dim', medium: 'bg-warn', high: 'bg-bad', critical: 'bg-bad' }

export function EventFeed({ limit = 12 }: { limit?: number }) {
  const events = useStore((s) => s.events)
  if (!events.length) return <Empty>Nothing has happened yet. Send a valve command to see it here.</Empty>
  return (
    <ol>
      <AnimatePresence initial={false}>
        {events.slice(0, limit).map((e) => (
          <motion.li key={e.id} initial={{ opacity: 0, backgroundColor: '#c49a4a40' }} animate={{ opacity: 1, backgroundColor: '#c49a4a00' }} transition={{ duration: 1.1 }}
            className="relative grid grid-cols-[4.6rem_1fr_auto] items-start gap-x-3 border-b border-line py-2.5 pl-4 last:border-b-0">
            <span aria-hidden className={`absolute bottom-3 left-0 top-3 w-[3px] ${MARK[e.severity]}`} />
            <time dateTime={e.ts} className="num text-dim">{time(e.ts)}</time>
            <div className="min-w-0">
              <p className="break-words"><span className="font-medium">{categoryName(e.category)}</span> <span className="code text-gilt">{e.command}</span></p>
              <p className="break-words text-[0.93rem] text-dim">{[e.actor, e.reason, sourceName(e.source)].filter(Boolean).join(', ')}</p>
            </div>
            {e.severity !== 'info' && <SeverityTag level={e.severity} />}
          </motion.li>
        ))}
      </AnimatePresence>
    </ol>
  )
}
