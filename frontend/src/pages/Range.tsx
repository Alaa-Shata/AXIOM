import { motion } from 'framer-motion'
import { Maximize, Pause, Play, RotateCcw, SkipForward } from 'lucide-react'
import { Component, useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { LockdownButton } from '../App'
import { categoryName } from '../components/events'
import Facility, { type Signal, type Sim, type Tone, type ViewId } from '../components/facility'
import { Button, Empty, Keys, Note, Outcome, Panel, time, useAction, useLoad } from '../components/ui'
import { ValveControls } from '../components/valve'
import { api, message, sendCommand } from '../lib/api'
import { rampStep, useIndicators } from '../lib/indicators'
import { impactOf, NOMINAL_FLOW, NORMAL_ANGLE, settled, steady, stepProcess, SUPPLY_TEXT, supplyOf } from '../lib/plant'
import { useStore } from '../lib/store'
import type { AttackInfo, AttackRun, AttackStep, Comparison, Snapshot, Version } from '../lib/types'

const SCENARIOS = ['unauthorized', 'brute_force', 'privilege', 'tampering', 'replay', 'out_of_range']
const VERSIONS: Version[] = [1, 2, 3]
const VIEW_INFO: Record<ViewId, [string, string]> = {
  overview: ['Water distribution facility', 'Reservoir, pumps, main valve and homes on one line. Click a part, or drag to look around and scroll to zoom.'],
  reservoir: ['Reservoir T-100', 'Stores treated water. The level falls when the homes draw more than the inlet brings in, and recovers when the valve closes.'],
  pumps: ['Pumps P-101 and P-102', 'P-101 is on duty, P-102 is the spare. With the valve closed the pump only runs at minimum flow. In a lockdown it stops.'],
  valve: ['Main valve CV-101', 'This is the valve the Arduino servo stands for. 0° puts the disc across the pipe, 90° along it. The disc follows the angle the device acknowledged.'],
  sensors: ['Virtual sensors', 'Pressure before and after the valve, and flow. All three are calculated from the valve angle: the prototype has no such sensors.'],
  station: ['Control station', 'Commands leave here. Login, role, value and lockdown are checked before a command reaches the cable. V3 also signs it.'],
  homes: ['Homes', 'The lamp at each building is blue with enough water pressure, amber when it is low and red when the supply is interrupted.'],
}

interface Replay { run: AttackRun; i: number; done: boolean } // done: this step has been answered

/** The facility stays usable through its panels when 3D graphics fail. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render = () => this.state.failed
    ? <Note tone="warn" className="m-4">This browser cannot show 3D graphics. The controls, the monitoring panel and the attack results still work.</Note>
    : this.props.children
}

// What an error code in the firmware's answer stands for (docs/PROTOCOL.md).
const CODES: Record<string, string> = {
  BAD_MAC: 'HMAC-SHA256 check', REPLAY: 'replay counter', RANGE: 'angle limit', AUTH_REQUIRED: 'signature requirement',
  NO_SESSION: 'session requirement', LOCKED: 'lockdown', STORAGE: 'storage check',
}
const mechanism = (s: AttackStep) => {
  const code = s.layer === 'Device firmware' && Object.keys(CODES).find((c) => s.response.includes(c))
  return code ? `${CODES[code]} in the device firmware (${code})` : s.layer
}
const mechanisms = (run: AttackRun) => [...new Set(run.steps.filter((s) => s.hostile && !s.accepted).map(mechanism))].join(', ')

const attack = (id: string, version: Version) =>
  api<AttackRun>('POST', '/attacks/run', { attack: id, version, live: false, start_angle: NORMAL_ANGLE })

// ---- guided demonstration ----
interface TourStep {
  view: ViewId; title: string; text: string; seconds: number
  command?: string // sent to the active device through the normal secured path
  attack?: Version // command tampering in the sandbox
  keep?: boolean // keep showing the sandbox
  until?: (s: Snapshot) => boolean // waits for a person
}
const TOUR: TourStep[] = [
  { view: 'overview', seconds: 8, title: 'A water distribution facility', text: 'One valve decides how much water reaches the homes. In our prototype an Arduino servo stands for that valve.' },
  { view: 'reservoir', seconds: 7, title: 'The reservoir', text: 'Treated water is stored here. Level, flow and pressure are simulated from the valve angle.' },
  { view: 'pumps', seconds: 7, title: 'The pumps', text: 'P-101 lifts the pressure of the line. P-102 is the spare.' },
  { view: 'valve', seconds: 9, title: 'Normal operation', text: 'An order for 60° passes every security check, and the device acknowledges it.', command: 'ANGLE 60' },
  { view: 'homes', seconds: 7, title: 'Water reaches the homes', text: 'Blue lamps mean enough pressure. This is what an attacker can disturb.' },
  { view: 'station', seconds: 8, title: 'The way of a command', text: 'From the control station a command runs along a cable to the valve. An attacker with access to that cable can change it.' },
  { view: 'valve', seconds: 9, title: 'Attack on V1: command tampering', text: 'The operator orders 10°. On the cable the attacker turns it into 90°. This runs in the sandbox, not on the hardware.', attack: 1 },
  { view: 'homes', seconds: 8, title: 'What it would cause', text: 'The line carries a flow that nobody ordered, and the operator still believes the valve is at 10°.', keep: true },
  { view: 'valve', seconds: 10, title: 'The same attack on V3', text: 'Every V3 command carries an HMAC-SHA256 tag. The changed command no longer matches its tag.', attack: 3 },
  { view: 'station', seconds: 5, title: 'Emergency lockdown', text: 'Press Emergency lockdown. It closes the prototype valve and blocks further commands. Closed is the safe state we chose for this prototype, not a rule for every plant.', until: (s) => s.lockdown.active },
  { view: 'overview', seconds: 5, title: 'Authorised recovery', text: 'Only an administrator can release the lockdown, with their password.', until: (s) => !s.lockdown.active },
  { view: 'homes', seconds: 9, title: 'Supply restored', text: 'The valve stayed closed after the release until this new order.', command: 'ANGLE 60' },
]

export default function Range() {
  const { snapshot, user, deviceEvent } = useStore()
  const { device, lockdown } = snapshot!
  const light = useIndicators()
  const stage = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<ViewId>('overview')
  const [round, setRound] = useState(0)
  const [replay, setReplay] = useState<Replay | null>(null)
  const [signal, setSignal] = useState<Signal | null>(null)
  const [tour, setTour] = useState<{ i: number; note: string; busy: boolean } | null>(null)
  const [playing, setPlaying] = useState(false)
  const token = useRef(0) // a newer tour step makes answers to older ones irrelevant
  const signals = useRef(0)
  const opened = useRef(performance.now())

  const step = replay?.run.steps[replay.i]
  const connected = device.status === 'connected'
  const target = step ? (replay!.done ? step.after : step.before) : connected ? device.acknowledged : null
  const pump = !!replay || !lockdown.active

  // ---- one process for the scene and the monitoring panel ----
  const sim = useRef<Sim>({ angle: target ?? 0, process: settled(target ?? 0), pump })
  useEffect(() => {
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const ms = Math.min(1000, now - last)
      last = now
      const s = sim.current
      s.pump = pump
      if (target !== null) s.angle = rampStep(s.angle, target, ms)
      s.process = stepProcess(s.process, s.angle, pump, ms / 1000)
    }, 50)
    return () => clearInterval(timer)
  }, [target, pump])

  const look = useCallback((v: ViewId) => { setView(v); setRound((r) => r + 1) }, [])
  const show = useCallback((s: Omit<Signal, 'id'>) => setSignal({ ...s, id: ++signals.current }), [])

  // ---- sandbox results, step by step ----
  const playStep = useCallback((run: AttackRun, i: number) => {
    const s = run.steps[i]
    setReplay({ run, i, done: false })
    show({ hostile: s.hostile, stop: s.layer === 'Device firmware' ? 'valve' : 'station', outcome: !s.accepted ? 'blocked' : s.hostile ? 'breach' : 'ok' })
  }, [show])
  const held = tour !== null && !playing
  useEffect(() => {
    if (!replay || held) return
    if (!replay.done) {
      const t = setTimeout(() => setReplay({ ...replay, done: true }), 1000)
      return () => clearTimeout(t)
    }
    if (replay.i + 1 < replay.run.steps.length) {
      const t = setTimeout(() => playStep(replay.run, replay.i + 1), 1900)
      return () => clearTimeout(t)
    }
  }, [replay, held, playStep])

  // Anything that happens on the active device takes the stage back from the sandbox.
  useEffect(() => {
    if (!deviceEvent || deviceEvent.at < opened.current) return
    setReplay(null)
    const { kind } = deviceEvent
    show({ hostile: false, stop: kind === 'alert' ? 'station' : 'valve', outcome: kind === 'accepted' || kind === 'lockdown' ? 'ok' : 'blocked' })
  }, [deviceEvent, show])
  useEffect(() => { if (lockdown.active) setReplay(null) }, [lockdown.active])

  // ---- guided demonstration ----
  const goTo = useCallback(async (i: number) => {
    const mine = ++token.current
    const s = TOUR[i]
    if (!s) { setTour(null); setPlaying(false); setReplay(null); look('overview'); return }
    if (!s.keep) setReplay(null)
    look(s.view)
    setTour({ i, note: '', busy: true })
    let note = ''
    try {
      if (s.command) {
        const r = await sendCommand(s.command)
        note = r.accepted ? `${r.command}: acknowledged by the ${useStore.getState().snapshot?.device.mode === 'live' ? 'real device' : 'virtual device'}.` : `${r.command} refused by ${r.layer}: ${r.reason}.`
      } else if (s.attack) {
        const run = await attack('tampering', s.attack)
        if (mine !== token.current) return
        playStep(run, 0)
        note = `${run.blocked ? `Stopped by ${mechanisms(run)}.` : 'The device carried it out.'} ${impactOf(run.steps).text}`
      }
    } catch (e) {
      note = message(e)
    }
    if (mine === token.current) setTour({ i, note, busy: false })
  }, [look, playStep])
  const current = tour && TOUR[tour.i]
  const waiting = !!current?.until && !current.until(snapshot!)
  useEffect(() => {
    if (!tour || !playing || tour.busy || waiting) return
    const t = setTimeout(() => goTo(tour.i + 1), TOUR[tour.i].seconds * 1000)
    return () => clearTimeout(t)
  }, [tour, playing, waiting, goTo])
  useEffect(() => () => { token.current++ }, [])

  const reset = () => { token.current++; setTour(null); setPlaying(false); setReplay(null); look('overview') }
  const replayRun = (run: AttackRun) => {
    token.current++
    setTour(null)
    setPlaying(false)
    look('valve')
    playStep(run, 0)
    stage.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  const breached = !!replay && replay.run.steps.slice(0, replay.i + (replay.done ? 1 : 0)).some((s) => s.hostile && s.accepted && s.before !== s.after)
  const refused = !!step && replay!.done && !step.accepted
  const tone: Tone = replay ? (breached ? 'breach' : refused ? 'blocked' : 'normal') : lockdown.active ? 'lockdown' : light.red ? 'blocked' : 'normal'
  const supply = target === null ? 'supply unknown' : SUPPLY_TEXT[supplyOf(steady(target, pump).network)].toLowerCase()
  const [title, text] = current ? [current.title, current.text] : VIEW_INFO[view]

  return (
    <div className="space-y-11">
      <div className="grid gap-7 2xl:grid-cols-[1fr_24rem]">
        <div ref={stage} className={`flex min-w-0 scroll-mt-20 flex-col overflow-hidden rounded-[3px] border bg-smoke transition-colors duration-500 ${tone === 'breach' || tone === 'lockdown' ? 'border-bad' : tone === 'blocked' ? 'border-warn' : 'border-edge'}`}>
          <div className="relative h-[min(68vh,46rem)] min-h-[26rem] flex-1">
            <div className="absolute inset-0 touch-none" role="img" aria-label={`Water facility, ${target === null ? 'valve position unknown' : `valve at ${target} degrees`}, ${supply}`}>
              <Guard>
                <Facility sim={sim} view={view} round={round} drift={playing} tone={tone} known={target !== null} signal={signal} onView={look}
                  green={replay ? replay.done && !!step?.accepted : light.green} red={replay ? refused : light.red} />
              </Guard>
            </div>
            {/* the picture sinks into the caption below it */}
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-[linear-gradient(0deg,#14100e,#14100e00)]" />
            <div className="pointer-events-none absolute inset-x-4 top-4 flex flex-col items-start gap-2 xl:flex-row">
              <StageStatus replay={replay} snapshot={snapshot!} onLeave={() => setReplay(null)} />
            </div>
          </div>
          <div className="relative -mt-14 px-5 pb-5 sm:px-7">
            <nav aria-label="Camera" className="mb-5 flex gap-1 overflow-x-auto">
              {(Object.keys(VIEW_INFO) as ViewId[]).map((v) => (
                <button key={v} aria-pressed={view === v} onClick={() => look(v)}
                  className="min-h-10 shrink-0 border-b-2 border-edge bg-smoke/70 px-3.5 capitalize text-dim transition-colors hover:text-bone aria-pressed:border-gilt aria-pressed:bg-raised aria-pressed:text-bone">{v}</button>
              ))}
              <button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen())} className="ml-auto flex min-h-10 shrink-0 items-center gap-2 bg-smoke/70 px-3 text-dim hover:text-bone"><Maximize size={16} aria-hidden />Full screen</button>
            </nav>
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
              <div className="min-h-[7.5rem] min-w-0 max-w-[46rem] flex-1 basis-80" aria-live="polite">
                <motion.div key={title} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
                  <h2 className="text-[clamp(1.8rem,3vw,2.6rem)]">{title}</h2>
                  <p className="mt-2 text-[1.08rem] text-[#d3c2a6]">{text}</p>
                </motion.div>
                {tour?.note && <p className="mt-2 border-l-[3px] border-gold pl-3">{tour.note}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {current?.until && user?.role !== 'guest' && <LockdownButton />}
                {tour
                  ? <>
                      <Button tone="primary" className="min-w-32" onClick={() => setPlaying(!playing)}>{playing ? <><Pause size={17} aria-hidden />Pause</> : <><Play size={17} aria-hidden />Continue</>}</Button>
                      <Button onClick={() => goTo(tour.i + 1)} disabled={tour.busy}><SkipForward size={17} aria-hidden />Next</Button>
                      <Button onClick={reset}><RotateCcw size={17} aria-hidden />Reset</Button>
                    </>
                  : user?.role !== 'guest' && <Button tone="primary" className="min-h-12 px-6 text-[1.05rem]" onClick={() => { setPlaying(true); void goTo(0) }}><Play size={18} aria-hidden />Start demonstration</Button>}
              </div>
            </div>
            {tour && <Progress at={tour.i} running={playing && !tour.busy && !waiting} waiting={waiting} />}
            {!tour && user?.role !== 'guest' && device.mode === 'live' && <p className="mt-3 text-warn">Live hardware: the demonstration sends ANGLE 60 twice, so the real servo will move. Its attacks stay in the sandbox.</p>}
          </div>
        </div>
        <Monitoring sim={sim} target={target} replay={replay} />
      </div>
      <div className="grid items-start gap-x-10 gap-y-9 xl:grid-cols-[23rem_1fr]">
        <Panel title="Valve control">
          <ValveControls />
          <p className="mt-5 border-t border-line pt-4 text-dim">
            {device.mode === 'live' ? 'Accepted commands move the real servo.' : 'Simulation mode: accepted commands move the virtual device.'} They take the same secured path as on every other page.
          </p>
        </Panel>
        {user?.role === 'guest'
          ? <Panel title="Cyberattack scenarios" kind="open"><Empty>Guests can watch the facility. Attack scenarios need an operator or administrator.</Empty></Panel>
          : <Scenarios onReplay={replayRun} />}
      </div>
    </div>
  )
}

/** Where the demonstration is. The current part fills while its time runs and starts again after a pause, as the step itself does. */
const Progress = ({ at, running, waiting }: { at: number; running: boolean; waiting: boolean }) => (
  <div className="mt-6">
    <div role="progressbar" aria-label="Progress of the demonstration" aria-valuemin={1} aria-valuemax={TOUR.length} aria-valuenow={at + 1} aria-valuetext={`Step ${at + 1} of ${TOUR.length}: ${TOUR[at].title}`} className="flex gap-1">
      {TOUR.map((s, i) => (
        <span key={s.title} title={s.title} className="h-1.5 flex-1 overflow-hidden bg-line">
          {i < at && <span className="block h-full bg-gold" />}
          {i === at && <span key={`${at}${running}`} className={`block h-full origin-left ${waiting ? 'bg-bad' : 'bg-gilt'}`} style={running ? { animation: `fill ${s.seconds}s linear both` } : undefined} />}
        </span>
      ))}
    </div>
    <p className="mt-2 flex justify-between text-dim"><span>Step <span className="num text-bone">{at + 1}</span> of <span className="num">{TOUR.length}</span></span><span>{waiting ? 'Waiting for a person' : running ? 'Playing' : 'Paused'}</span></p>
  </div>
)

/** Says at all times whether the picture shows the active device or the sandbox. */
function StageStatus({ replay, snapshot, onLeave }: { replay: Replay | null; snapshot: Snapshot; onLeave: () => void }) {
  const { device, lockdown } = snapshot
  if (replay) {
    const s = replay.run.steps[replay.i]
    const tone = !replay.done ? 'border-edge bg-smoke/92' : s.accepted ? (s.hostile ? 'border-bad bg-breach/95' : 'border-ok bg-smoke/92') : 'border-warn bg-smoke/92'
    return (
      <div role="status" className={`pointer-events-auto max-w-lg border-l-[3px] px-4 py-3 transition-colors duration-300 ${tone}`}>
        <p className="flex flex-wrap items-center gap-x-3 text-[1.05rem] font-medium">Sandbox, V{replay.run.version}: {replay.run.title}<button className="font-normal text-gilt underline underline-offset-4" onClick={onLeave}>Back to the active device</button></p>
        <p className="code mt-1 [overflow-wrap:anywhere] text-gilt">{s.sent}</p>
        <p className="mt-1">
          {!replay.done ? <span className="text-dim">On its way…</span>
            : s.accepted ? <span className={s.hostile ? 'text-bad' : 'text-ok'}>{s.hostile ? 'Attack carried out by the device.' : 'Normal command carried out.'} {s.effect}.</span>
              : <span className="text-warn">Stopped by {mechanism(s)}. {s.effect}.</span>}
        </p>
      </div>
    )
  }
  return (
    <>
      <p className="shrink-0 border-l-[3px] border-gold bg-smoke/88 px-3 py-1.5 max-sm:shrink">
        {device.mode === 'live' ? <span className="text-warn">Live hardware</span> : <span className="text-gilt">Simulation</span>}
        <span className="text-dim">{device.status === 'connected' ? (device.mode === 'live' ? ': angle acknowledged by the Arduino' : ': angle acknowledged by the virtual device') : `: ${device.error || 'no device connected'}`}</span>
      </p>
      {lockdown.active && (
        <p role="status" className="max-w-lg border-l-[3px] border-bad bg-breach/95 px-4 py-2 xl:max-w-none xl:flex-1">
          <strong className="block font-head text-[1.45rem] font-semibold leading-tight">Emergency lockdown</strong>
          {/* on a phone the banner above the page says the same, and the facility stays visible */}
          <span className="max-sm:hidden">Cause: {lockdown.reason}. Started by {lockdown.actor}{lockdown.since && ` at ${time(lockdown.since)}`}. Commands are blocked until an administrator releases it.</span>
        </p>
      )}
    </>
  )
}

const SECURITY_EVENTS = new Set(['command_rejected', 'access_denied', 'integrity_failure', 'replay', 'downgrade', 'lockdown', 'login_failed', 'login_blocked', 'attack_test'])
const LEVEL = { normal: 'text-ok', elevated: 'text-warn', high: 'text-bad', critical: 'text-bad' }

function Monitoring({ sim, target, replay }: { sim: RefObject<Sim>; target: number | null; replay: Replay | null }) {
  const { snapshot, events } = useStore()
  const { device, lockdown, threat } = snapshot!
  const [history, setHistory] = useState<number[]>([])
  useEffect(() => {
    const t = setInterval(() => setHistory((h) => [...h.slice(-119), sim.current.process.flow]), 250)
    return () => clearInterval(t)
  }, [sim])
  const p = sim.current.process
  const supply = supplyOf(p.network)
  const last = events.find((e) => SECURITY_EVENTS.has(e.category))
  const connected = device.status === 'connected'
  const facts: [string, ReactNode, string][] = [
    ['Hardware', device.mode === 'live' ? (connected ? `Arduino on ${device.port}` : device.status === 'lost' ? 'Connection lost' : device.status) : 'Not in use (simulation)', device.mode === 'live' ? (connected ? 'text-ok' : 'text-bad') : ''],
    ['Security version', replay ? `V${replay.run.version} in the sandbox` : `V${device.version}`, (replay?.run.version ?? device.version) === 3 ? 'text-ok' : 'text-warn'],
    ['Threat level', <span className="capitalize">{threat.level}</span>, LEVEL[threat.level]],
    ['Lockdown', lockdown.active ? 'Active' : 'Not active', lockdown.active ? 'text-bad' : 'text-ok'],
  ]
  return (
    <Panel title="Monitoring" className="max-2xl:[&_.process]:mt-0">
      <div className="grid gap-x-8 gap-y-5 max-2xl:lg:grid-cols-2">
      <div>
      <div className="flex items-center justify-between">
        <span>Valve target<span className="block text-dim">{replay ? 'sandbox device' : device.mode === 'live' ? 'acknowledged by the Arduino' : 'acknowledged by the virtual device'}</span></span>
        <span className="fig text-[3.4rem]">{target === null ? '–' : `${target}°`}</span>
      </div>
      <dl className="mt-3 divide-y divide-line border-t border-line">
        {facts.map(([k, v, color]) => <div key={k} className="flex justify-between gap-3 py-2"><dt className="text-dim">{k}</dt><dd className={`text-right font-medium ${color}`}>{v}</dd></div>)}
        <div className="py-2"><dt className="text-dim">Latest security event</dt><dd>{last ? <>{categoryName(last.category)} <span className="text-dim">{[last.reason, time(last.ts)].filter(Boolean).join(', ')}</span></> : 'None yet'}</dd></div>
      </dl>
      </div>
      <div className="border border-dashed border-edge p-4">
        <h3 className="text-[1.3rem]">Water process</h3><p className="text-warn">Simulated, not measured</p>
        <Meter name="Reservoir" value={p.level} max={100} unit="%" low={20} />
        <Meter name="Flow" value={p.flow} max={NOMINAL_FLOW} unit="m³/h" />
        <svg viewBox="0 0 240 34" className="mt-2 h-12 w-full" preserveAspectRatio="none" role="img" aria-label="Flow during the last 30 seconds">
          <path d="M0 33.5H240" stroke="#3d2b20" />
          <polyline fill="none" stroke="#8fb7bd" strokeWidth="2" vectorEffect="non-scaling-stroke" points={history.map((v, i) => `${(i + 120 - history.length) * (240 / 119)},${32 - (v / NOMINAL_FLOW) * 29}`).join(' ')} />
        </svg>
        <Meter name="Pressure before the valve" value={p.header} max={6} unit="bar" digits={1} />
        <Meter name="Pressure in the network" value={p.network} max={6} unit="bar" digits={1} low={1.5} />
        <div className="mt-3 flex justify-between border-t border-line pt-3"><span className="text-dim">Pump P-101</span><span className="font-medium">{!sim.current.pump ? 'Stopped' : p.flow < 2 ? 'Minimum flow' : 'Running'}</span></div>
        <div className="flex justify-between"><span className="text-dim">Distribution</span><span className={`font-medium ${{ supplied: 'text-ok', low: 'text-warn', interrupted: 'text-bad' }[supply]}`}>{SUPPLY_TEXT[supply]}</span></div>
      </div>
      </div>
    </Panel>
  )
}

function Meter({ name, value, max, unit, digits = 0, low }: { name: string; value: number; max: number; unit: string; digits?: number; low?: number }) {
  return (
    <div className="mt-3">
      <div className="flex justify-between"><span className="text-dim">{name}</span><span className="num font-medium">{value.toFixed(digits)} {unit}</span></div>
      <div className="relative mt-1 h-[7px] overflow-hidden bg-line">
        <div className={`h-full ${low !== undefined && value < low ? 'bg-warn' : 'bg-[#5f99a3]'}`} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
      </div>
    </div>
  )
}

function Scenarios({ onReplay }: { onReplay: (run: AttackRun) => void }) {
  const list = useLoad(() => api<{ attacks: AttackInfo[]; comparison: Comparison | null }>('GET', '/attacks'))
  const [chosen, setChosen] = useState(SCENARIOS[0])
  const [version, setVersion] = useState<Version>(1)
  const [runs, setRuns] = useState<AttackRun[]>([])
  const { busy, error, run } = useAction()
  if (!list.data) return <Panel title="Cyberattack scenarios">{list.error ? <Note tone="bad">{list.error}</Note> : <Empty>Loading…</Empty>}</Panel>
  const info = list.data.attacks.find((a) => a.id === chosen)!
  const overall = list.data.comparison

  const one = () => run('one', async () => { const r = await attack(chosen, version); setRuns([r]); onReplay(r) })
  const all = () => run('all', async () => {
    const results: AttackRun[] = []
    for (const v of VERSIONS) results.push(await attack(chosen, v)) // the backend runs one test at a time
    setRuns(results)
  })
  return (
    <Panel title="Cyberattack scenarios" kind="open">
      <div role="group" aria-label="Attack" className="flex flex-wrap gap-2">
        {SCENARIOS.map((id) => (
          <button key={id} aria-pressed={id === chosen} onClick={() => { setChosen(id); setRuns([]) }}
            className="min-h-11 border border-line px-4 text-dim transition-colors hover:border-edge hover:text-bone aria-pressed:border-gold aria-pressed:bg-raised aria-pressed:text-bone">{list.data!.attacks.find((a) => a.id === id)!.title}</button>
        ))}
      </div>
      <p className="mt-5 max-w-[70ch] text-[1.1rem]">{info.summary}</p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Keys label="Security version" options={VERSIONS.map((v) => [v, `V${v}`] as const)} value={version} onChange={setVersion} />
        <Button tone="primary" busy={busy === 'one'} disabled={!!busy} onClick={one}>Attack the facility</Button>
        <Button busy={busy === 'all'} disabled={!!busy} onClick={all}>Compare V1, V2 and V3</Button>
      </div>
      <p className="mt-4 max-w-[85ch] text-dim">Each run uses a separate virtual device that starts at {NORMAL_ANGLE}°, so the conditions are the same for every version. The active device and the real servo are never touched.</p>
      {error && <Note tone="bad" className="mt-3">{error}</Note>}
      {runs.length === 3 && <BeforeAfter before={runs[0]} after={runs[2]} />}
      {runs.length > 0 && (
        <div className={`mt-6 grid gap-5 ${runs.length > 1 ? 'lg:grid-cols-3' : ''}`}>
          {runs.map((r) => <RunCard key={r.version} run={r} onReplay={() => onReplay(r)} />)}
        </div>
      )}
      {runs.length === 3 && (
        <p className="mt-6 max-w-[85ch] border-t border-line pt-4 text-dim">
          These results cover only this attack{overall && <>. In the last run of all {overall.rows.length} attacks V1 stopped {overall.blocked[1]}, V2 {overall.blocked[2]} and V3 {overall.blocked[3]}</>}. No version is safe against everything: whoever holds the V3 board can read its key.
        </p>
      )}
    </Panel>
  )
}

function BeforeAfter({ before, after }: { before: AttackRun; after: AttackRun }) {
  return (
    <div className="mt-7 grid gap-px overflow-hidden border border-line bg-line md:grid-cols-2">
      {([['Before: V1', before], ['After: V3', after]] as const).map(([label, r]) => {
        const impact = impactOf(r.steps)
        return (
          <section key={label} className={`p-6 ${impact.severe ? 'bg-breach' : 'bg-soot'}`}>
            <h3 className="text-[2rem]">{label}</h3>
            <p className="mb-4 mt-2 min-h-[3em]">{impact.text}</p>
            <FlowBar name="Before" value={impact.flowBefore} />
            <FlowBar name="Attacked" value={impact.flowAfter} bad={impact.severe} />
          </section>
        )
      })}
    </div>
  )
}

const FlowBar = ({ name, value, bad }: { name: string; value: number; bad?: boolean }) => (
  <div className="mt-2 grid grid-cols-[6.5rem_1fr_5.5rem] items-center gap-2">
    <span className="text-dim">{name}</span>
    <span className="h-3.5 bg-smoke"><motion.span initial={{ width: 0 }} animate={{ width: `${(value / NOMINAL_FLOW) * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} className={`block h-full ${bad ? 'bg-[#d2553a]' : 'bg-[#5f99a3]'}`} /></span>
    <span className="num text-right">{Math.round(value)} m³/h</span>
  </div>
)

function RunCard({ run, onReplay }: { run: AttackRun; onReplay: () => void }) {
  const impact = impactOf(run.steps)
  const refused = run.attempts - run.got_through
  return (
    <section aria-label={`Result V${run.version}`} className={`flex min-w-0 flex-col border border-t-[3px] border-line bg-soot p-5 ${run.blocked ? 'border-t-ok' : 'border-t-bad'}`}>
      <div className="flex items-center justify-between gap-2"><h3 className="fig font-fig! text-[2.8rem]">V{run.version}</h3><Outcome accepted={run.blocked}>{run.blocked ? 'Attack stopped' : 'Attack succeeded'}</Outcome></div>
      <dl className="mt-4 space-y-3">
        <div><dt className="text-dim">Security layer responsible</dt><dd>{mechanisms(run) || 'None stopped it'}</dd></div>
        <div><dt className="text-dim">Consequence in the facility (simulated)</dt><dd className={impact.severe ? 'text-bad' : ''}>{impact.text}</dd></div>
        <div><dt className="text-dim">Water distribution</dt><dd>{SUPPLY_TEXT[impact.supply]}</dd></div>
        <div><dt className="text-dim">Hostile attempts refused</dt><dd className="num">{refused} of {run.attempts}</dd></div>
      </dl>
      <h4 className="mt-4 text-dim">Timeline</h4>
      <ol className="mt-1 space-y-1.5 border-l border-line pl-3">
        {run.steps.map((s, i) => <TimelineStep key={i} step={s} />)}
      </ol>
      <div className="flex-1" /><Button className="mt-5 w-full" onClick={onReplay}><Play size={15} aria-hidden />Show in the facility</Button>
    </section>
  )
}

const TimelineStep = ({ step: s }: { step: AttackStep }) => (
  <li>
    <span className={!s.hostile ? 'text-dim' : s.accepted ? 'text-bad' : 'text-ok'}>{!s.hostile ? 'Normal use' : s.accepted ? 'Carried out' : `Stopped by ${mechanism(s)}`}</span>
    <span className="code block [overflow-wrap:anywhere]">{s.sent.length > 60 ? `${s.sent.slice(0, 60)}…` : s.sent}</span>
    <span className="num text-dim">{s.before}° → {s.after}°</span>
  </li>
)
