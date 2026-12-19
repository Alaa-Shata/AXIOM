import { motion } from 'framer-motion'
import { ShieldCheck, ShieldX } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Chain, type LinkState } from '../components/chain'
import { Comparison } from '../components/comparison'
import { Button, Empty, Keys, Loading, Note, Outcome, Panel, PasswordDialog, SeverityTag, useAction, useLoad } from '../components/ui'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import type { AttackInfo, AttackRun, Comparison as ComparisonData, Version } from '../lib/types'

// Each layer and the first version that has it.
const LAYERS: [string, Version][] = [
  ['Brute-force protection', 2], ['Authentication', 2], ['Role authorization', 2], ['Input validation', 1], ['Device firmware', 1],
]
const VERSIONS: [Version, string][] = [[1, 'V1'], [2, 'V2'], [3, 'V3']]
const EASE = [0.22, 1, 0.36, 1] as const

export default function Attacks() {
  const { snapshot, user } = useStore()
  const list = useLoad(() => api<{ attacks: AttackInfo[]; armed_seconds: number; comparison: ComparisonData | null }>('GET', '/attacks'))
  const [chosen, setChosen] = useState('unauthorized')
  const [version, setVersion] = useState<Version>(3)
  const [result, setResult] = useState<AttackRun | null>(null)
  const [comparison, setComparison] = useState<ComparisonData | null>(null)
  const [arming, setArming] = useState(false)
  const [armedUntil, setArmedUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const { busy, error, run } = useAction()

  useEffect(() => { if (list.data) { setComparison(list.data.comparison); setArmedUntil(Date.now() + list.data.armed_seconds * 1000) } }, [list.data])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  if (!list.data) return list.error ? <Note tone="bad">{list.error}</Note> : <Loading />
  const attack = list.data.attacks.find((a) => a.id === chosen)!
  const liveReady = snapshot!.device.mode === 'live' && snapshot!.device.status === 'connected'
  const armed = liveReady && armedUntil > now
  const left = Math.ceil((armedUntil - now) / 1000)
  const shownVersion = armed ? snapshot!.device.version : version

  const start = () => run('run', async () => {
    setResult(null)
    setResult(await api('POST', '/attacks/run', { attack: chosen, version: shownVersion, live: armed }))
  })
  const disarm = () => run('disarm', async () => { await api('POST', '/attacks/disarm'); setArmedUntil(0) })

  return (
    <div className="space-y-10">
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[17rem_1fr]">
        <section className="min-w-0">
          <h2 className="mb-3 text-[1.45rem]">Attack</h2>
          <ul className="max-lg:flex max-lg:gap-1 max-lg:overflow-x-auto max-lg:pb-2 lg:border-l lg:border-line">
            {list.data.attacks.map((a) => (
              <li key={a.id} className="shrink-0">
                <button aria-pressed={a.id === chosen} onClick={() => { setChosen(a.id); setResult(null) }}
                  className="min-h-11 w-full border-transparent px-4 py-2 text-left text-dim transition-colors hover:bg-raised hover:text-bone aria-pressed:border-gold aria-pressed:bg-raised aria-pressed:text-bone max-lg:whitespace-nowrap max-lg:border-b-[3px] lg:-ml-px lg:border-l-[3px]">{a.title}</button>
              </li>
            ))}
          </ul>
        </section>
        <div className="min-w-0 space-y-8">
          <section>
            <motion.div key={attack.id} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4, ease: EASE }}>
              <h2 className="text-[2.4rem]">{attack.title}</h2>
              <p className="mt-3 max-w-[65ch] text-[1.1rem]">{attack.summary}</p>
              <p className="mt-1 max-w-[65ch] text-dim">Attacker's goal: {attack.goal.charAt(0).toLowerCase() + attack.goal.slice(1)}.</p>
            </motion.div>
            <div className={`mt-6 rounded-[3px] border p-4 sm:p-5 ${armed ? 'border-bad bg-breach' : 'border-line bg-soot'}`}>
              <div className="flex flex-wrap items-center gap-3">
                <Keys label="Security version to attack" options={VERSIONS} value={shownVersion} disabled={armed} onChange={(v) => { setVersion(v); setResult(null) }} />
                <Button tone={armed ? 'danger' : 'primary'} busy={busy === 'run'} onClick={start}>{armed ? 'Run on the real device' : 'Run in the sandbox'}</Button>
                {armed
                  ? <><span className="fig text-[1.5rem] text-warn">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left</span><Button onClick={disarm}>Back to sandbox</Button></>
                  : liveReady && user?.role === 'admin' && <Button onClick={() => setArming(true)}>Test the real device</Button>}
              </div>
              <p className="mt-3 text-dim">
                {armed ? 'Commands go to the physical prototype. Angles stay between 0° and 90°, and the valve is closed after the test.'
                  : 'The sandbox uses a separate virtual device. It runs the same security code and cannot affect the main system.'}
              </p>
              {error && <Note tone="bad" className="mt-3">{error}</Note>}
            </div>
          </section>
          {result ? <Result run={result} /> : <div className="border-y border-line"><Empty>Run the attack to see what each security layer answers.</Empty></div>}
        </div>
      </div>
      <Panel title="V1, V2 and V3 compared" kind="open" aside={
        <Button busy={busy === 'compare'} onClick={() => run('compare', async () => setComparison(await api('POST', '/attacks/compare')))}>Run all attacks</Button>}>
        {comparison ? <Comparison data={comparison} /> : <Empty>Not run yet. This sends the same eight attacks to all three versions in the sandbox.</Empty>}
      </Panel>
      {arming && (
        <PasswordDialog title="Allow tests on the real device?" confirm="Allow for 5 minutes" danger onClose={() => setArming(false)}
          onConfirm={async (password) => setArmedUntil(Date.now() + (await api<{ armed_seconds: number }>('POST', '/attacks/arm', { password })).armed_seconds * 1000)}>
          The servo will move during some attacks. Keep hands and cables clear of the valve. Login guessing uses a test account, never a real one.
        </PasswordDialog>
      )}
    </div>
  )
}

function Result({ run }: { run: AttackRun }) {
  const hostile = run.steps.filter((s) => s.hostile)
  const links = LAYERS.map(([name, since]): { name: string; state: LinkState; note: string } => {
    const stopped = hostile.filter((s) => !s.accepted && s.layer === name).length
    if (since > run.version) return { name, state: 'absent', note: `Not in V${run.version}` }
    if (name === 'Device firmware' && run.got_through) return { name, state: 'off', note: `Executed ${run.got_through}` }
    return stopped ? { name, state: 'ok', note: `Stopped ${stopped}` } : { name, state: 'idle', note: 'Stopped none' }
  })
  return (
    <section aria-label={`Result against V${run.version}`}>
      <motion.div role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }}
        className={`mb-8 flex items-center gap-5 border-l-[3px] p-5 ${run.blocked ? 'border-ok bg-[#1d2a24]' : 'border-bad bg-breach'}`}>
        {run.blocked ? <ShieldCheck className="shrink-0 text-ok" size={46} strokeWidth={1.5} aria-hidden /> : <ShieldX className="shrink-0 text-bad" size={46} strokeWidth={1.5} aria-hidden />}
        <div>
          <p className="font-head text-[2.1rem] font-semibold leading-none">{run.blocked ? 'Attack stopped' : 'Attack succeeded'}</p>
          <p className="mt-1.5 text-[#d8c9b0]">
            V{run.version}{run.source === 'live-test' ? ' on the real device' : ' in the sandbox'}. {run.blocked ? `Hostile attempts refused: ${run.attempts} of ${run.attempts}.` : `${run.got_through} of ${run.attempts} hostile attempts got through. V${run.version} does not protect against this.`}
          </p>
        </div>
      </motion.div>
      <Chain label="Security layers" links={links} />
      <ol className="mt-8">
        {run.steps.map((s, i) => (
          <motion.li key={i} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.2, duration: 0.35, ease: EASE }}
            className="grid gap-x-5 gap-y-2 border-t border-line py-4 md:grid-cols-[2rem_1fr_auto]">
            <span className="fig text-[1.6rem] text-dim">{i + 1}</span>
            <div className="min-w-0">
              <p className="font-medium">{s.title}{!s.hostile && <span className="font-normal text-dim"> (normal use)</span>}</p>
              <dl className="mt-1.5 grid grid-cols-[4.5rem_1fr] gap-y-0.5">
                <dt className="text-dim">Sent</dt><dd className="code break-all">{s.sent}</dd>
                <dt className="text-dim">Answer</dt><dd className="code break-all">{s.response}</dd>
              </dl>
              <p className={`mt-1.5 ${s.hostile && s.before !== s.after ? 'text-bad' : 'text-dim'}`}>{s.effect} ({run.source === 'live-test' ? 'acknowledged by the real device' : 'virtual device'}).</p>
            </div>
            <div className="md:text-right"><Outcome accepted={s.accepted} /><p className="mt-1 text-dim">by {s.layer}</p></div>
          </motion.li>
        ))}
      </ol>
      {run.alerts.length > 0 && (
        <div className="border-t border-line pt-5">
          <h3 className="mb-3 text-[1.3rem]">What threat detection made of it</h3>
          <ul className="space-y-2">
            {run.alerts.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3"><SeverityTag level={a.severity} />{a.title}{a.lockdown && <span className="text-dim">(outside a test this starts a lockdown)</span>}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
