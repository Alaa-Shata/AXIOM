import { Activity, BarChart3, Bell, Boxes, ChevronsLeft, ChevronsRight, CircuitBoard, Crosshair, Factory, Gauge, KeyRound, LogOut, OctagonAlert, PlugZap, ScrollText, Search, SlidersHorizontal, Unplug, Users as UsersIcon, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion, MotionConfig } from 'framer-motion'
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType, type FormEvent, type KeyboardEvent } from 'react'
import { frame } from './components/hall'
import { Button, Dialog, Field, Loading, Mark, Note, PasswordDialog, useAction, Wheel } from './components/ui'
import { api } from './lib/api'
import { matches } from './lib/search'
import { useStore } from './lib/store'
import type { Role, User } from './lib/types'
import Attacks from './pages/Attacks'
import Audit from './pages/Audit'
import CommandCenter from './pages/CommandCenter'
import Entry from './pages/Entry'
import Hardware from './pages/Hardware'
import System from './pages/System'
import Threats from './pages/Threats'
import Users from './pages/Users'
import Valve from './pages/Valve'

// These bring large libraries, so they load when first opened.
const Twin = lazy(() => import('./pages/Twin'))
const Range = lazy(() => import('./pages/Range'))
const Analytics = lazy(() => import('./pages/Analytics'))

const ALL: Role[] = ['admin', 'operator', 'guest']
const STAFF: Role[] = ['admin', 'operator']
interface Page { id: string; label: string; about: string; icon: LucideIcon; roles: Role[]; page: ComponentType; group: string; view: [number, string] } // view: picture of the hall and the part of it that is shown
const PAGES: Page[] = [
  { id: 'command', label: 'Command center', about: 'The state of the device, the path to it, and what has happened.', icon: Gauge, roles: ALL, page: CommandCenter, group: 'Operate', view: [0, '46%'] },
  { id: 'valve', label: 'Valve control', about: 'Ask for an angle and see what the device accepts.', icon: SlidersHorizontal, roles: ALL, page: Valve, group: 'Operate', view: [32, '40%'] },
  { id: 'twin', label: 'Digital twin', about: 'The valve in three dimensions, at the angle the device acknowledged.', icon: Boxes, roles: ALL, page: Twin, group: 'Operate', view: [16, '62%'] },
  { id: 'range', label: 'Industrial Cyber Range', about: 'A water facility in which commands, attacks and lockdowns have visible consequences.', icon: Factory, roles: ALL, page: Range, group: 'Operate', view: [48, '45%'] },
  { id: 'hardware', label: 'Hardware view', about: 'The prototype on the bench. Choose a part to see what it does.', icon: CircuitBoard, roles: ALL, page: Hardware, group: 'Inspect', view: [24, '70%'] },
  { id: 'attacks', label: 'Attack simulation', about: 'Controlled attacks against a separate sandbox device.', icon: Crosshair, roles: STAFF, page: Attacks, group: 'Defend', view: [40, '48%'] },
  { id: 'threats', label: 'Threat detection', about: 'Alerts, the rules that raise them, and the current threat level.', icon: Activity, roles: ALL, page: Threats, group: 'Defend', view: [12, '48%'] },
  { id: 'analytics', label: 'Analytics', about: 'Commands, violations, logins and attack tests over time.', icon: BarChart3, roles: ALL, page: Analytics, group: 'Defend', view: [8, '50%'] },
  { id: 'audit', label: 'Audit log', about: 'Every event, sealed into one chain.', icon: ScrollText, roles: STAFF, page: Audit, group: 'Defend', view: [44, '52%'] },
  { id: 'users', label: 'Users', about: 'Accounts, roles and open sessions.', icon: UsersIcon, roles: ['admin'], page: Users, group: 'Administer', view: [4, '42%'] },
  { id: 'system', label: 'Connection', about: 'Simulation or real hardware, the security version, and the cable between them.', icon: PlugZap, roles: ['admin'], page: System, group: 'Administer', view: [20, '58%'] },
]

const hashPage = () => location.hash.slice(1).split('?')[0]

export default function App() {
  const { booting, bootError, user, boot } = useStore()
  useEffect(() => { void boot() }, [boot])
  // Whoever just logged in walks through the window; a reload goes straight to work.
  const fromEntry = useRef(false)
  if (!booting && !bootError && !user) fromEntry.current = true
  return (
    <MotionConfig reducedMotion="user">
      {booting ? <Loading what="Starting AXIOM" />
        : bootError ? <main className="mx-auto mt-24 max-w-md space-y-4 p-4"><Note tone="bad">{bootError}</Note><Button onClick={boot}>Try again</Button></main>
        : user ? <><Shell user={user} />{fromEntry.current && <Threshold key={user.username} />}</> : <Entry />}
    </MotionConfig>
  )
}

/** A short passage from the hall into the workspace. It never takes a click. */
const Threshold = () => (
  <motion.div aria-hidden initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.9, ease: 'easeIn' }} className="pointer-events-none fixed inset-0 z-50 overflow-hidden bg-smoke">
    <motion.div initial={{ scale: 1 }} animate={{ scale: 1.5 }} transition={{ duration: 0.95, ease: 'easeIn' }} className="absolute inset-0 origin-[40%_47%] bg-cover bg-center" style={{ backgroundImage: `url(${frame(48)})` }} />
  </motion.div>
)

function Shell({ user }: { user: User }) {
  const { snapshot, linked, logOut } = useStore()
  const pages = PAGES.filter((p) => p.roles.includes(user.role))
  const [hash, setHash] = useState(hashPage)
  const [changing, setChanging] = useState(false)
  const [searching, setSearching] = useState(false)
  const [narrow, setNarrow] = useState(() => localStorage.getItem('axiom.nav') === 'narrow')
  useEffect(() => {
    const update = () => setHash(hashPage())
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearching((s) => !s) } }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  const active = pages.find((p) => p.id === hash) ?? pages[0]
  useEffect(() => { document.title = `${active.label} · AXIOM`; scrollTo(0, 0) }, [active.label])

  const leave = async () => {
    await api('POST', '/logout').catch(() => {})
    location.hash = '' // the next user starts at the beginning
    logOut()
  }
  const resize = () => { localStorage.setItem('axiom.nav', narrow ? 'wide' : 'narrow'); setNarrow(!narrow) }
  const account = { user, onPassword: () => setChanging(true), onLeave: leave }

  return (
    <div className={`min-h-dvh lg:grid ${narrow ? 'lg:grid-cols-[4.75rem_1fr]' : 'lg:grid-cols-[15.5rem_1fr]'}`}>
      {/* one navigation: a rail on wide screens, a dock at the thumb on narrow ones */}
      <aside className="z-30 border-line bg-soot max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:border-t max-lg:pb-[env(safe-area-inset-bottom)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r">
        <div className={`flex items-center gap-3 pb-5 pt-5 max-lg:hidden short:py-3 ${narrow ? 'justify-center' : 'px-5'}`}>
          <Wheel size={34} className="shrink-0 text-gold" />
          {!narrow && <p className="text-[2.1rem] leading-none"><Mark /></p>}
        </div>
        <nav aria-label="Modules" className="flex overflow-x-auto max-lg:gap-1 max-lg:p-1.5 lg:flex-1 lg:flex-col lg:overflow-y-auto lg:px-3">
          {pages.map(({ id, label, icon: Icon, group }, i) => {
            const on = id === active.id
            return (
              <div key={id} className="shrink-0">
                {group !== pages[i - 1]?.group && <p aria-hidden className={`pb-1 text-[0.9rem] text-dim max-lg:hidden ${i ? 'pt-5 short:pt-2' : ''} ${narrow ? 'mx-2 mb-2 mt-3 h-px bg-line p-0! text-[0]' : 'px-2.5'}`}>{group}</p>}
                <a href={`#${id}`} aria-current={on ? 'page' : undefined} title={narrow ? label : undefined} aria-label={label}
                  ref={(el) => { if (on && innerWidth < 1024) el?.scrollIntoView({ block: 'nearest', inline: 'center' }) }}
                  className={`relative flex items-center rounded-[2px] text-dim transition-colors hover:bg-raised hover:text-bone aria-[current]:text-bone max-lg:w-[4.9rem] max-lg:flex-col max-lg:gap-1 max-lg:px-1 max-lg:py-2 max-lg:text-center max-lg:text-[0.78rem] max-lg:leading-tight lg:min-h-10 lg:gap-3 lg:short:min-h-8 ${narrow ? 'lg:justify-center' : 'lg:px-2.5'}`}>
                  {on && <motion.span layoutId="nav" aria-hidden transition={{ type: 'spring', stiffness: 420, damping: 38 }} className="absolute inset-0 rounded-[2px] bg-raised max-lg:border-t-2 max-lg:border-gold lg:border-l-[3px] lg:border-gold" />}
                  <Icon size={19} aria-hidden className={`relative shrink-0 ${on ? 'text-gilt' : ''}`} />
                  <span className={`relative ${narrow ? 'lg:hidden' : ''}`}>{label}</span>
                </a>
              </div>
            )
          })}
        </nav>
        <div className={`border-t border-line p-3 max-lg:hidden ${narrow ? 'flex flex-col items-center' : ''}`}>
          <div className={narrow ? 'flex flex-col' : 'flex items-center justify-between gap-2 pl-2'}><AccountInfo {...account} narrow={narrow} /></div>
          <button onClick={resize} aria-expanded={!narrow} aria-label={narrow ? 'Widen the navigation' : 'Narrow the navigation'} title={narrow ? 'Widen the navigation' : undefined}
            className="mt-1 flex min-h-9 items-center gap-2 rounded-[2px] px-2 text-dim hover:text-bone">{narrow ? <ChevronsRight size={18} aria-hidden /> : <><ChevronsLeft size={18} aria-hidden />Narrow</>}</button>
        </div>
      </aside>

      <div className="min-w-0 max-lg:pb-24">
        <div className="flex items-center justify-between gap-3 bg-soot px-4 pt-2.5 lg:hidden">
          <p className="flex items-center gap-2 text-[1.7rem] leading-none"><Wheel size={26} className="text-gold" /><Mark /></p>
          <div className="flex items-center gap-2"><AccountInfo {...account} /></div>
        </div>
        <StatusBar onSearch={() => setSearching(true)} />
        <div className="relative">
          <Backdrop page={active} />
          <main className="relative mx-auto max-w-[1680px] px-4 pb-10 pt-6 lg:px-8 lg:pt-9">
            <div className="space-y-3 empty:hidden [&:not(:empty)]:mb-6">
              {!linked && snapshot && <Note tone="bad">Contact with the AXIOM backend is lost. Values below may be out of date. Reconnecting…</Note>}
              {snapshot && <DeviceBanner admin={user.role === 'admin'} />}
            </div>
            <motion.div key={active.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
              <h1 className="text-[clamp(2.5rem,4vw,3.75rem)] [text-shadow:0_2px_18px_#14100e]">{active.label}</h1>
              <p className="mb-7 mt-1.5 max-w-[70ch] text-[1.05rem] text-[#cdbb9f] [text-shadow:0_1px_10px_#14100e] lg:mb-9">{active.about}</p>
              {snapshot ? <Suspense fallback={<Loading />}><active.page /></Suspense> : <Loading what="Connecting to the platform" />}
            </motion.div>
          </main>
        </div>
      </div>
      {changing && <ChangePassword onClose={() => setChanging(false)} />}
      {searching && <Finder pages={pages} onClose={() => setSearching(false)} />}
    </div>
  )
}

/** A dim view into the hall behind each page title. Every module looks at another part of it. */
const Backdrop = ({ page }: { page: Page }) => (
  <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[21rem] overflow-hidden max-lg:h-52">
    <AnimatePresence initial={false}>
      <motion.div key={page.id} initial={{ opacity: 0, scale: 1.06 }} animate={{ opacity: 0.5, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.8 }}
        className="absolute inset-0 bg-cover [mask-image:linear-gradient(90deg,transparent_22%,#000_62%)]" style={{ backgroundImage: `url(${frame(page.view[0])})`, backgroundPosition: `50% ${page.view[1]}` }} />
    </AnimatePresence>
    <div className="absolute inset-0 bg-[linear-gradient(0deg,#14100e,#14100e00_80%)]" />
  </div>
)

const AccountInfo = ({ user, onPassword, onLeave, narrow }: { user: User; onPassword: () => void; onLeave: () => void; narrow?: boolean }) => (
  <>
    {!narrow && <div className="min-w-0 max-lg:text-right max-lg:leading-tight"><p className="truncate font-medium">{user.username}</p><p className="text-[0.9rem] capitalize text-dim">{user.role}</p></div>}
    <div className={narrow ? 'flex flex-col' : 'flex'}>
      <button onClick={onPassword} aria-label="Change password" title="Change password" className="rounded-[2px] p-2.5 text-dim hover:bg-raised hover:text-bone"><KeyRound size={18} /></button>
      <button onClick={onLeave} aria-label="Log out" title="Log out" className="rounded-[2px] p-2.5 text-dim hover:bg-raised hover:text-bone"><LogOut size={18} /></button>
    </div>
  </>
)

/** Goes to any module this role may open. Ctrl+K from anywhere. */
function Finder({ pages, onClose }: { pages: Page[]; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const found = pages.filter((p) => matches(query, `${p.label} ${p.about} ${p.group}`))
  const open = (p?: Page) => { if (p) { location.hash = p.id; onClose() } }
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % Math.max(1, found.length)) }
    if (e.key === 'Enter') { e.preventDefault(); open(found[at]) }
  }
  return (
    <dialog ref={dialog} aria-label="Find a module" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}
      className="mx-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] rounded-[3px] border border-edge border-t-[3px] border-t-gold bg-soot p-0 text-bone shadow-[0_24px_80px_#000c]">
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search size={19} className="text-dim" aria-hidden />
        <input autoFocus role="combobox" aria-expanded aria-controls="found" aria-activedescendant={found[at] && `find-${found[at].id}`} aria-label="Find a module" placeholder="Find a module"
          className="min-h-14 flex-1 bg-transparent text-[1.1rem] outline-none placeholder:text-dim" value={query} onChange={(e) => { setQuery(e.target.value); setAt(0) }} onKeyDown={keys} />
      </div>
      <ul id="found" role="listbox" aria-label="Modules" className="max-h-[55vh] overflow-y-auto p-2">
        {found.map((p, i) => (
          <li key={p.id} id={`find-${p.id}`} role="option" aria-selected={i === at} onMouseMove={() => setAt(i)} onClick={() => open(p)}
            className="flex cursor-pointer items-center gap-3.5 rounded-[2px] border-l-[3px] border-transparent px-3 py-2 aria-selected:border-gold aria-selected:bg-raised">
            <p.icon size={19} aria-hidden className="shrink-0 text-gilt" /><span className="min-w-0">{p.label}<span className="block truncate text-[0.93rem] text-dim">{p.about}</span></span>
          </li>
        ))}
        {!found.length && <li className="px-3 py-5 text-dim">No module matches “{query}”.</li>}
      </ul>
    </dialog>
  )
}

const THREAT = { normal: 'text-ok', elevated: 'text-warn', high: 'text-bad', critical: 'text-bad' }

function StatusBar({ onSearch }: { onSearch: () => void }) {
  const { snapshot, user, alerts } = useStore()
  if (!snapshot) return null
  const { device, lockdown, threat } = snapshot
  const connected = device.status === 'connected'
  const open = alerts.filter((a) => !a.acknowledged_by).length
  const items: [string, string, string][] = [
    ['Mode', device.mode === 'live' ? `Live hardware${device.port ? ` (${device.port})` : ''}` : 'Simulation', device.mode === 'live' ? 'text-warn' : 'text-gilt'],
    ['Device', connected ? (device.mode === 'live' ? 'Connected' : 'Virtual device') : device.status === 'lost' ? 'Connection lost' : device.status, connected ? 'text-ok' : 'text-bad'],
    ['Security', `V${device.version}${device.demo_profile ? ' demonstration' : ''}`, device.version === 3 ? 'text-ok' : 'text-warn'],
    ['Threat level', threat.level, THREAT[threat.level]],
  ]
  return (
    <header className={`sticky top-0 z-20 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2 transition-colors duration-500 lg:px-8 ${lockdown.active ? 'border-bad bg-[#54201a]' : 'border-line bg-soot'}`}>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 sm:gap-x-9">
        {items.map(([k, v, color]) => (
          <div key={k}><dt className={`text-[0.87rem] leading-tight ${lockdown.active ? 'text-[#dcc7a8]' : 'text-dim'}`}>{k}</dt>
            <dd className={`font-medium leading-tight first-letter:uppercase ${lockdown.active ? 'text-bone' : color}`}>{v}</dd></div>
        ))}
      </dl>
      <div className="flex items-center gap-2 max-sm:w-full [&>:last-child]:max-sm:ml-auto">
        <a href="#threats" aria-label={`${open} open alerts`} title={`${open} open alerts`} className={`relative flex min-h-10 items-center gap-1.5 rounded-[2px] px-2.5 hover:bg-raised ${open ? 'text-warn' : 'text-dim'}`}>
          <Bell size={18} aria-hidden /><AnimatePresence mode="popLayout" initial={false}><motion.span key={open} initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="num font-medium">{open}</motion.span></AnimatePresence>
        </a>
        <button onClick={onSearch} aria-label="Find a module" className="flex min-h-10 items-center gap-2 rounded-[2px] px-2.5 text-dim hover:bg-raised hover:text-bone"><Search size={18} aria-hidden /><kbd className="font-sans text-[0.9rem] max-xl:hidden">Ctrl K</kbd></button>
        {user?.role !== 'guest' && <LockdownButton />}
      </div>
    </header>
  )
}

export function LockdownButton() {
  const { snapshot, user } = useStore()
  const [asking, setAsking] = useState(false)
  const { busy, error, run, setError } = useAction()
  const active = snapshot?.lockdown.active
  return (
    <div>
      {!active
        // One press, no confirmation: an emergency stop has to be immediate.
        ? <Button tone="danger" busy={!!busy} onClick={() => run('lock', () => api('POST', '/lockdown', {}))}><OctagonAlert size={18} aria-hidden />Emergency lockdown</Button>
        : user?.role === 'admin' ? <Button className="border-bone/60 bg-smoke/60" onClick={() => setAsking(true)}>Release lockdown</Button> : <span className="text-[#dcc7a8]">Waiting for an administrator</span>}
      <AnimatePresence>
        {error && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed right-4 top-20 z-30 max-w-sm"><Note tone="bad">{error} <button className="underline" onClick={() => setError('')}>Dismiss</button></Note></motion.div>}
      </AnimatePresence>
      {asking && (
        <PasswordDialog title="Release the lockdown?" confirm="Release lockdown" onClose={() => setAsking(false)} onConfirm={(password) => api('POST', '/lockdown/release', { password })}>
          The valve stays closed until someone moves it. Reason for the lockdown: {snapshot?.lockdown.reason}.
        </PasswordDialog>
      )}
    </div>
  )
}

function DeviceBanner({ admin }: { admin: boolean }) {
  const { device, lockdown } = useStore((s) => s.snapshot)!
  return (
    <>
      {lockdown.active && (
        <Note tone="bad">
          <strong>Emergency lockdown is active.</strong> Started by {lockdown.actor}: {lockdown.reason}.{' '}
          {lockdown.device_confirmed ? 'The device confirmed the close command.' : 'The device has not confirmed closing. Check the valve by eye.'}
        </Note>
      )}
      {device.mode === 'live' && device.status !== 'connected' && device.status !== 'connecting' && (
        <Note tone="warn">
          <Unplug size={16} className="mr-1.5 inline" aria-hidden />
          {device.status === 'lost' ? 'The physical device stopped answering. Retrying every few seconds.' : device.error || 'No physical device is connected.'}
          {' '}No simulated values are shown in its place.{admin && <> <a className="underline" href="#system">Open connection settings</a></>}
        </Note>
      )}
      {device.demo_profile && <Note tone="warn">Demonstration profile: this board runs V{device.version} firmware, which does not authenticate commands on the cable.</Note>}
    </>
  )
}

function ChangePassword({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const { busy, error, run } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await run('save', () => api('POST', '/me/password', { current, new: next }))) onClose()
  }
  return (
    <Dialog title="Change password" onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <Field label="Current password"><input className="field" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password" hint="At least 10 characters. Your other sessions will be logged out."><input className="field" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        {error && <Note tone="bad">{error}</Note>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" tone="primary" busy={!!busy}>Change password</Button></div>
      </form>
    </Dialog>
  )
}
