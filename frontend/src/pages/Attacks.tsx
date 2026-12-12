import { motion } from 'framer-motion'
import { ShieldCheck, ShieldX } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Chain, type LinkState } from '../components/chain'
import { Comparison } from '../components/comparison'
import { Button, Empty, Loading, Note, Outcome, Panel, PasswordDialog, SeverityTag, useAction, useLoad } from '../components/ui'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import type { AttackInfo, AttackRun, Comparison as ComparisonData, Version } from '../lib/types'

// Each layer and the first version that has it.
const LAYERS: [string, Version][] = [
  ['Brute-force protection', 2], ['Authentication', 2], ['Role authorization', 2], ['Input validation', 1], ['Device firmware', 1],
]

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
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[17rem_1fr]">
        <Panel title="Attack">
          <ul className="space-y-1">
            {list.data.attacks.map((a) => (
              <li key={a.id}>
                <button aria-pressed={a.id === chosen} onClick={() => { setChosen(a.id); setResult(null) }}
                  className="w-full rounded-[3px] border border-transparent px-3 py-2 text-left text-dim hover:bg-raised hover:text-ink aria-pressed:border-cyan/50 aria-pressed:bg-raised aria-pressed:text-ink">{a.title}</button>
              </li>
            ))}
          </ul>
        </Panel>
        <div className="min-w-0 space-y-4">
          <Panel title={attack.title}>
            <p>{attack.summary}</p>
            <p className="text-dim">Attacker's goal: {attack.goal.charAt(0).toLowerCase() + attack.goal.slice(1)}.</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <div role="group" aria-label="Security version to attack" className="flex">
                {([1, 2, 3] as Version[]).map((v) => (
                  <button key={v} disabled={armed} aria-pressed={shownVersion === v} onClick={() => { setVersion(v); setResult(null) }}
                    className="border border-[#35536f] px-4 py-1.5 not-first:border-l-0 first:rounded-l-[3px] last:rounded-r-[3px] disabled:opacity-50 aria-pressed:bg-cyan aria-pressed:font-semibold aria-pressed:text-abyss">V{v}</button>
                ))}
              </div>
              <Button tone={armed ? 'danger' : 'primary'} busy={busy === 'run'} onClick={start}>{armed ? 'Run on the real device' : 'Run in the sandbox'}</Button>
              {armed
                ? <><span className="num text-warn">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left</span><Button onClick={disarm}>Back to sandbox</Button></>
                : liveReady && user?.role === 'admin' && <Button onClick={() => setArming(true)}>Test the real device</Button>}
            </div>
            <p className="mt-3 text-[0.9rem] text-dim">
              {armed ? 'Commands go to the physical prototype. Angles stay between 0° and 90°, and the valve is closed after the test.'
                : 'The sandbox uses a separate virtual device. It runs the same security code and cannot affect the main system.'}
            </p>
            {error && <Note tone="bad" className="mt-3">{error}</Note>}
          </Panel>
          {result ? <Result run={result} /> : <Panel><Empty>Run the attack to see what each security layer answers.</Empty></Panel>}
        </div>
      </div>
      <Panel title="V1, V2 and V3 compared" aside={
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
    if (name === 'Device firmware' && run.got_through) return { name, state: 'ok', note: `Executed ${run.got_through}` }
    return stopped ? { name, state: 'blocked', note: `Stopped ${stopped}` } : { name, state: 'idle', note: 'Stopped none' }
  })
  return (
    <Panel title={`Result against V${run.version}${run.source === 'live-test' ? ' on the real device' : ''}`}>
      <div role="status" className={`mb-4 flex items-center gap-3 rounded-[4px] border p-3 ${run.blocked ? 'border-ok/60' : 'border-bad bg-[#3a1015]'}`}>
        {run.blocked ? <ShieldCheck className="shrink-0 text-ok" size={30} aria-hidden /> : <ShieldX className="shrink-0 text-bad" size={30} aria-hidden />}
        <div>
          <p className="font-head text-2xl font-semibold leading-tight">{run.blocked ? 'Attack stopped' : 'Attack succeeded'}</p>
          <p className="text-dim">{run.blocked ? `Hostile attempts refused: ${run.attempts} of ${run.attempts}.` : `${run.got_through} of ${run.attempts} hostile attempts got through. V${run.version} does not protect against this.`}</p>
        </div>
      </div>
      <Chain label="Security layers" links={links} />
      <ol className="mt-5 space-y-3">
        {run.steps.map((s, i) => (
          <motion.li key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.22, duration: 0.25 }}
            className="grid gap-x-4 gap-y-1 border-t border-line pt-3 md:grid-cols-[1.5rem_1fr_auto]">
            <span className="num text-dim">{i + 1}</span>
            <div className="min-w-0">
              <p className="font-medium">{s.title}{!s.hostile && <span className="font-normal text-dim"> (normal use)</span>}</p>
              <dl className="num mt-1 grid grid-cols-[5.5rem_1fr] text-[0.87rem]">
                <dt className="text-dim">sent</dt><dd className="break-all">{s.sent}</dd>
                <dt className="text-dim">answer</dt><dd className="break-all">{s.response}</dd>
              </dl>
              <p className={`mt-1 text-[0.92rem] ${s.hostile && s.before !== s.after ? 'text-bad' : 'text-dim'}`}>{s.effect} ({run.source === 'live-test' ? 'acknowledged by the real device' : 'virtual device'}).</p>
            </div>
            <div className="md:text-right"><Outcome accepted={s.accepted} /><p className="mt-1 text-[0.88rem] text-dim">by {s.layer}</p></div>
          </motion.li>
        ))}
      </ol>
      {run.alerts.length > 0 && (
        <div className="mt-5 border-t border-line pt-3">
          <h3 className="mb-2 text-lg">What threat detection made of it</h3>
          <ul className="space-y-2">
            {run.alerts.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2"><SeverityTag level={a.severity} />{a.title}{a.lockdown && <span className="text-dim">(outside a test this starts a lockdown)</span>}</li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  )
}
