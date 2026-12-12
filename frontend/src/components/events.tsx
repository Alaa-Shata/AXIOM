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

export function EventFeed({ limit = 12 }: { limit?: number }) {
  const events = useStore((s) => s.events)
  if (!events.length) return <Empty>Nothing has happened yet. Send a valve command to see it here.</Empty>
  return (
    <ol className="divide-y divide-line">
      <AnimatePresence initial={false}>
        {events.slice(0, limit).map((e) => (
          <motion.li key={e.id} initial={{ opacity: 0, backgroundColor: '#35c9e833' }} animate={{ opacity: 1, backgroundColor: '#35c9e800' }} transition={{ duration: 0.9 }}
            className="grid grid-cols-[4.6rem_1fr_auto] items-start gap-2 py-2">
            <time dateTime={e.ts} className="num pt-px text-[0.85rem] text-dim">{time(e.ts)}</time>
            <div className="min-w-0">
              <p className="break-words"><span className="font-medium">{categoryName(e.category)}</span> <span className="num text-[0.9rem]">{e.command}</span></p>
              <p className="break-words text-[0.88rem] text-dim">{[e.actor, e.reason, sourceName(e.source)].filter(Boolean).join(' · ')}</p>
            </div>
            {e.severity !== 'info' && <SeverityTag level={e.severity} />}
          </motion.li>
        ))}
      </AnimatePresence>
    </ol>
  )
}
