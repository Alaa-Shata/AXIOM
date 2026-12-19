import { motion, useScroll, useTransform } from 'framer-motion'
import { ArrowDown } from 'lucide-react'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Hall } from '../components/hall'
import { Button, Field, Mark, Note, useAction, Wheel } from '../components/ui'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import type { User } from '../lib/types'

const VERSIONS = [
  ['V1', 'Basic protection', 'Strict command checks and safety limits.'],
  ['V2', 'Access control', 'Adds logins, roles, lockout, alerts and a device lockdown.'],
  ['V3', 'Advanced security', 'Adds signed commands, replay protection and a lockdown that survives a reset.'],
]

/** The hall, the story beside it, and the form. The form never moves out of reach. */
export default function Entry() {
  const { scrollYProgress } = useScroll()
  const fade = useTransform(scrollYProgress, [0, 0.12], [1, 0])
  return (
    <main className="relative">
      <div className="fixed inset-0 overflow-hidden bg-smoke">
        <Hall progress={scrollYProgress} />
        <div aria-hidden className="candle absolute inset-0 bg-[radial-gradient(40rem_26rem_at_42%_44%,#e0843f2e,transparent)]" />
        <div aria-hidden className="absolute inset-0 bg-[linear-gradient(90deg,#14100ee0,#14100e80_30%,#14100e00_56%,#14100ed9)] max-lg:bg-[linear-gradient(180deg,#14100e40,#14100e8c_30%,#14100ebf_55%,#14100e66)]" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-1/2 bg-[linear-gradient(0deg,#14100ef2,transparent)] max-lg:hidden" />
      </div>

      <div className="relative mx-auto max-w-[1760px] lg:grid lg:grid-cols-[1fr_minmax(416px,36%)] lg:px-12 xl:px-20">
        <header className="flex flex-col justify-end px-5 pt-8 max-lg:items-center max-lg:text-center lg:h-dvh lg:px-0 lg:pb-14">
          <motion.div initial={{ opacity: 0, y: 26 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.3, ease: [0.22, 1, 0.36, 1] }}>
            <h1 aria-label="AXIOM" className="text-[clamp(4.6rem,13.5vw,13.5rem)] font-medium leading-[0.78] text-bone lg:-ml-2"><Mark /></h1>
            <p className="mt-5 max-w-[34rem] text-balance text-[clamp(1.02rem,1.5vw,1.4rem)] leading-snug lg:mt-8">Secure Industrial Control Systems and Cyberattack Simulation Platform</p>
            <p className="mt-1.5 text-dim">Team Vanguard</p>
          </motion.div>
          <motion.p style={{ opacity: fade }} className="mt-10 flex items-center gap-3 text-dim max-lg:hidden" aria-hidden>
            <span className="relative block h-10 w-px overflow-hidden bg-edge"><span className="cue absolute inset-0 bg-gilt" /></span>Scroll to walk through the hall
          </motion.p>
        </header>

        <div className="max-lg:px-5 max-lg:pb-16 max-lg:pt-7 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="lg:sticky lg:top-0 lg:flex lg:h-dvh lg:items-center lg:justify-end"><AccessForm /></div>
        </div>

        <div className="max-lg:px-5 lg:col-start-1">
          <Chapter title="One valve decides how much water reaches the homes.">
            <p>In the prototype an Arduino servo stands for that valve. Software asks for an angle. The device checks the request itself and answers with the angle it accepted.</p>
          </Chapter>
          <Chapter title="Every command to the valve has to prove where it came from.">
            <p>An attacker does not need to stand in this hall. Access to the network, an account or the cable is enough to try. AXIOM runs each attack in a sandbox and shows which layer stopped it, or that none did.</p>
          </Chapter>
          <Chapter title="Three levels of protection, the same attacks.">
            <dl className="border-b border-edge/70">
              {VERSIONS.map(([v, name, text]) => (
                <div key={v} className="grid grid-cols-[4.5rem_1fr] items-baseline border-t border-edge/70 py-4"><dt className="fig text-[2.4rem] text-gilt">{v}</dt><dd><span className="font-semibold">{name}</span><span className="block text-[#d3c2a6]">{text}</span></dd></div>
              ))}
            </dl>
          </Chapter>
          <Chapter title="What nobody measured is never shown as measured." last>
            <p>The prototype has no position, flow or pressure sensor. Acknowledged angles come from the device. Calculated values are marked as simulated. Everything else says that it is not available.</p>
            <Button className="mt-6 bg-smoke/70" onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}>Back to the entrance</Button>
          </Chapter>
        </div>
      </div>
    </main>
  )
}

function Chapter({ title, children, last }: { title: string; children: ReactNode; last?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] })
  const y = useTransform(scrollYProgress, [0, 0.5, 1], [70, 0, -70])
  const opacity = useTransform(scrollYProgress, last ? [0.1, 0.36, 1] : [0.1, 0.36, 0.64, 0.86], last ? [0, 1, 1] : [0, 1, 1, 0])
  return (
    <section ref={ref} className="flex min-h-[78dvh] flex-col justify-center py-10 lg:min-h-dvh">
      <motion.div style={{ y, opacity }} className="max-w-[38rem] text-[1.15rem] leading-relaxed text-[#e0d0b5] [text-shadow:0_1px_14px_#14100e]">
        <h2 className="mb-5 text-[clamp(2.1rem,4.2vw,4rem)] leading-[1.02] text-bone">{title}</h2>
        {children}
      </motion.div>
    </section>
  )
}

function AccessForm() {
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
    <motion.div initial={{ opacity: 0, y: 34 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.1, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
      className="w-full max-lg:mx-auto max-lg:max-w-[416px] lg:w-[416px]">
      {/* pointed arch, drawn as two nested shapes so that its edge reads as brass */}
      <div aria-hidden className="relative h-[151px] max-lg:hidden">
        <div className="lancet absolute inset-0 bg-edge" />
        <div className="lancet absolute inset-x-0 bottom-0 top-[3px] origin-bottom scale-x-[0.9952] bg-soot" />
        <Wheel size={76} className={`absolute bottom-0 left-[170px] text-gold ${busy ? 'turn' : ''}`} />
      </div>
      <form onSubmit={submit} className="space-y-5 rounded-b-[3px] border border-edge bg-soot p-6 sm:p-8 lg:border-t-0 lg:pt-5">
        <h2 className="text-[1.9rem] lg:text-center">{needsSetup ? 'First start' : 'Enter the platform'}</h2>
        {needsSetup && <Note>Choose the administrator account. There is no default password.</Note>}
        <Field label="Username"><input className="field" autoComplete="username" autoCapitalize="none" required autoFocus value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
        <Field label="Password" hint={needsSetup ? 'At least 10 characters.' : undefined}>
          <input className="field" type="password" autoComplete={needsSetup ? 'new-password' : 'current-password'} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <Note tone="bad">{error}</Note>}
        <Button type="submit" tone="primary" busy={!!busy} className="min-h-12 w-full text-[1.05rem]">{needsSetup ? 'Create administrator' : 'Log in'}</Button>
        {needsSetup && error && <Button className="w-full" onClick={boot}>Reload</Button>}
      </form>
      <p className="mt-5 flex items-center justify-center gap-2 text-dim lg:hidden"><ArrowDown size={16} aria-hidden />What this platform does</p>
    </motion.div>
  )
}
