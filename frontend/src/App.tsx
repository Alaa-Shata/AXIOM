import { Activity, BarChart3, Boxes, CircuitBoard, Crosshair, Factory, Gauge, KeyRound, LogOut, OctagonAlert, PlugZap, ScrollText, SlidersHorizontal, Unplug, Users as UsersIcon, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion, MotionConfig } from 'framer-motion'
import { lazy, Suspense, useEffect, useState, type ComponentType, type FormEvent } from 'react'
import { Button, Dialog, Field, Loading, Note, PasswordDialog, useAction } from './components/ui'
import { api } from './lib/api'
import { useStore } from './lib/store'
import type { Role, User } from './lib/types'
import Attacks from './pages/Attacks'
import Audit from './pages/Audit'
import CommandCenter from './pages/CommandCenter'
import Hardware from './pages/Hardware'
import System from './pages/System'
import Threats from './pages/Threats'
import Users from './pages/Users'
import Valve from './pages/Valve'

// These two bring large libraries, so they load when first opened.
const Twin = lazy(() => import('./pages/Twin'))
const Range = lazy(() => import('./pages/Range'))
const Analytics = lazy(() => import('./pages/Analytics'))

const ALL: Role[] = ['admin', 'operator', 'guest']
const STAFF: Role[] = ['admin', 'operator']
const PAGES: { id: string; label: string; icon: LucideIcon; roles: Role[]; page: ComponentType }[] = [
  { id: 'command', label: 'Command center', icon: Gauge, roles: ALL, page: CommandCenter },
  { id: 'valve', label: 'Valve control', icon: SlidersHorizontal, roles: ALL, page: Valve },
  { id: 'twin', label: 'Digital twin', icon: Boxes, roles: ALL, page: Twin },
  { id: 'range', label: 'Industrial Cyber Range', icon: Factory, roles: ALL, page: Range },
  { id: 'hardware', label: 'Hardware view', icon: CircuitBoard, roles: ALL, page: Hardware },
  { id: 'attacks', label: 'Attack simulation', icon: Crosshair, roles: STAFF, page: Attacks },
  { id: 'threats', label: 'Threat detection', icon: Activity, roles: ALL, page: Threats },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, roles: ALL, page: Analytics },
  { id: 'audit', label: 'Audit log', icon: ScrollText, roles: STAFF, page: Audit },
  { id: 'users', label: 'Users', icon: UsersIcon, roles: ['admin'], page: Users },
  { id: 'system', label: 'Connection', icon: PlugZap, roles: ['admin'], page: System },
]

const hashPage = () => location.hash.slice(1).split('?')[0]

export default function App() {
  const { booting, bootError, user, boot } = useStore()
  useEffect(() => { void boot() }, [boot])
  return (
    <MotionConfig reducedMotion="user">
      {booting ? <Loading what="Starting AXIOM" />
        : bootError ? <main className="mx-auto mt-24 max-w-md space-y-4 p-4"><Note tone="bad">{bootError}</Note><Button onClick={boot}>Try again</Button></main>
        : user ? <Shell user={user} /> : <Login />}
    </MotionConfig>
  )
}

function Login() {
  const { needsSetup, logIn, boot } = useStore()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run('login', async () => logIn(await api<User>('POST', needsSetup ? '/setup' : '/login', { username, password })))
    if (!ok) setPassword('')
  }
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.2fr_1fr]">
      <div className="relative hidden overflow-hidden border-r border-line bg-panel lg:block" aria-hidden>
        <LoginPipe />
        <p className="absolute bottom-10 left-10 max-w-sm font-head text-3xl leading-tight">Every command to the valve has to prove where it came from.</p>
      </div>
      <form onSubmit={submit} className="m-auto w-full max-w-sm space-y-4 p-6">
        <div className="mb-8">
          <h1 className="text-5xl">AXIOM</h1>
          <p className="text-dim">Secure Industrial Control Systems and Cyberattack Simulation Platform</p>
          <p className="mt-1 text-dim">Team Vanguard</p>
        </div>
        {needsSetup && <Note>First start: choose the administrator account. There is no default password.</Note>}
        <Field label="Username"><input className="field" autoComplete="username" autoCapitalize="none" required autoFocus value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
        <Field label="Password" hint={needsSetup ? 'At least 10 characters.' : undefined}>
          <input className="field" type="password" autoComplete={needsSetup ? 'new-password' : 'current-password'} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <Note tone="bad">{error}</Note>}
        <Button type="submit" tone="primary" busy={!!busy} className="w-full">{needsSetup ? 'Create administrator' : 'Log in'}</Button>
        {needsSetup && error && <Button className="w-full" onClick={boot}>Reload</Button>}
      </form>
    </main>
  )
}

/** A closed valve holding back the flow: the platform's job in one picture. */
const LoginPipe = () => (
  <svg viewBox="0 0 800 700" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice">
    <path d="M0 250h800M0 410h800" stroke="#35536f" strokeWidth="14" />
    <rect y="257" width="396" height="146" fill="#3b8cff" opacity="0.22" />
    {[285, 315, 345, 375].map((y, i) => <path key={y} d={`M0 ${y}H380`} className="flow" stroke="#7db5ff" strokeWidth="5" style={{ animationDuration: `${2 + i * 0.3}s` }} />)}
    <rect x="388" y="256" width="20" height="148" rx="5" fill="#dce8f2" />
    <path d="M398 250v-90M340 160h116" stroke="#8ba3b8" strokeWidth="14" strokeLinecap="round" />
    {[360, 436].map((x) => <path key={x} d={`M${x} 232v196`} stroke="#4d6982" strokeWidth="18" />)}
  </svg>
)

function Shell({ user }: { user: User }) {
  const { snapshot, linked, logOut } = useStore()
  const pages = PAGES.filter((p) => p.roles.includes(user.role))
  const [hash, setHash] = useState(hashPage)
  const [changing, setChanging] = useState(false)
  useEffect(() => {
    const update = () => setHash(hashPage())
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  const active = pages.find((p) => p.id === hash) ?? pages[0]
  useEffect(() => { document.title = `${active.label} · AXIOM` }, [active.label])

  const leave = async () => {
    await api('POST', '/logout').catch(() => {})
    location.hash = '' // the next user starts at the beginning
    logOut()
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[13.5rem_1fr]">
      <aside className="border-line bg-panel max-lg:border-b lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r">
        <p className="px-4 pt-3 font-head text-2xl font-semibold leading-tight lg:pb-4 lg:pt-5">AXIOM<span className="block font-sans text-[0.85rem] font-normal text-dim">Team Vanguard</span></p>
        <nav aria-label="Modules" className="flex gap-1 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:overflow-y-auto">
          {pages.map(({ id, label, icon: Icon }) => (
            <a key={id} href={`#${id}`} aria-current={id === active.id ? 'page' : undefined}
              className="flex shrink-0 items-center gap-2.5 rounded-[3px] px-3 py-2 text-dim hover:bg-raised hover:text-ink aria-[current]:bg-raised aria-[current]:text-ink">
              <Icon size={18} aria-hidden className={id === active.id ? 'text-cyan' : ''} />{label}
            </a>
          ))}
        </nav>
        <div className="flex items-center justify-between gap-2 border-t border-line p-3 max-lg:hidden">
          <AccountInfo user={user} onPassword={() => setChanging(true)} onLeave={leave} />
        </div>
      </aside>
      <div className="min-w-0">
        <StatusBar />
        <div className="flex items-center justify-between border-b border-line px-4 py-2 lg:hidden">
          <AccountInfo user={user} onPassword={() => setChanging(true)} onLeave={leave} />
        </div>
        <main className="mx-auto max-w-[1500px] space-y-4 p-4 lg:p-6">
          {!linked && snapshot && <Note tone="bad">Contact with the AXIOM backend is lost. Values below may be out of date. Reconnecting…</Note>}
          {snapshot && <DeviceBanner admin={user.role === 'admin'} />}
          <h1 className="text-4xl">{active.label}</h1>
          {snapshot
            ? <Suspense fallback={<Loading />}><motion.div key={active.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}><active.page /></motion.div></Suspense>
            : <Loading what="Connecting to the platform" />}
        </main>
      </div>
      {changing && <ChangePassword onClose={() => setChanging(false)} />}
    </div>
  )
}

const AccountInfo = ({ user, onPassword, onLeave }: { user: User; onPassword: () => void; onLeave: () => void }) => (
  <>
    <div className="min-w-0"><p className="truncate font-medium">{user.username}</p><p className="text-[0.85rem] capitalize text-dim">{user.role}</p></div>
    <div className="flex">
      <button onClick={onPassword} aria-label="Change password" title="Change password" className="rounded p-2 text-dim hover:text-ink"><KeyRound size={18} /></button>
      <button onClick={onLeave} aria-label="Log out" title="Log out" className="rounded p-2 text-dim hover:text-ink"><LogOut size={18} /></button>
    </div>
  </>
)

const THREAT = { normal: 'text-ok', elevated: 'text-warn', high: 'text-bad', critical: 'text-bad' }

function StatusBar() {
  const { snapshot, user } = useStore()
  if (!snapshot) return null
  const { device, lockdown, threat } = snapshot
  const connected = device.status === 'connected'
  const items: [string, string, string][] = [
    ['Mode', device.mode === 'live' ? `Live hardware${device.port ? ` · ${device.port}` : ''}` : 'Simulation', device.mode === 'live' ? 'text-warn' : 'text-cyan'],
    ['Device', connected ? (device.mode === 'live' ? 'Connected' : 'Virtual device') : device.status === 'lost' ? 'Connection lost' : device.status, connected ? 'text-ok' : 'text-bad'],
    ['Security', `V${device.version}${device.demo_profile ? ' demonstration' : ''}`, device.version === 3 ? 'text-ok' : 'text-warn'],
    ['Threat level', threat.level, THREAT[threat.level]],
  ]
  return (
    <header className={`sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2 lg:px-6 ${lockdown.active ? 'border-bad bg-[#3a1015]' : 'border-line bg-abyss/95'}`}>
      <dl className="flex flex-wrap gap-x-7 gap-y-1">
        {items.map(([k, v, color]) => (
          <div key={k}><dt className="text-[0.8rem] text-dim">{k}</dt><dd className={`font-medium first-letter:uppercase ${color}`}>{v}</dd></div>
        ))}
      </dl>
      {user?.role !== 'guest' && <LockdownButton />}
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
        : user?.role === 'admin' ? <Button onClick={() => setAsking(true)}>Release lockdown</Button> : <span className="text-dim">Waiting for an administrator</span>}
      <AnimatePresence>
        {error && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed right-4 top-20 z-30 max-w-sm bg-panel"><Note tone="bad">{error} <button className="underline" onClick={() => setError('')}>Dismiss</button></Note></motion.div>}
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
      <form onSubmit={submit} className="space-y-4">
        <Field label="Current password"><input className="field" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password" hint="At least 10 characters. Your other sessions will be logged out."><input className="field" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        {error && <Note tone="bad">{error}</Note>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" tone="primary" busy={!!busy}>Change password</Button></div>
      </form>
    </Dialog>
  )
}
