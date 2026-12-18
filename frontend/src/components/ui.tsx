import { AlertTriangle, CircleCheck, Info, Loader2, X } from 'lucide-react'
import { animate, useReducedMotion } from 'framer-motion'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from 'react'
import { message } from '../lib/api'
import type { Severity } from '../lib/types'

/** The name in blackletter, except for the X: its blackletter form reads as another letter. */
export const Mark = () => <span className="whitespace-nowrap font-mark">A<span className="font-head">X</span>IOM</span>

/** The mark of AXIOM: a valve handwheel that is also a rose window. */
export const Wheel = ({ size = 28, className = '' }: { size?: number; className?: string }) => (
  <svg viewBox="-50 -50 100 100" width={size} height={size} className={className} fill="none" stroke="currentColor" aria-hidden>
    <circle r="44" strokeWidth="6" /><circle r="10" fill="currentColor" stroke="none" />
    {Array.from({ length: 8 }, (_, i) => (
      <g key={i} transform={`rotate(${i * 45})`}>
        <path d="M0 -44V-8" strokeWidth="2.5" />
        <path d="M0 -10C9 -16 11 -28 0 -38C-11 -28 -9 -16 0 -10" strokeWidth="2.5" transform="rotate(22.5)" />
      </g>
    ))}
  </svg>
)

/** `plate` is a surface of its own. `open` sits on the page, for content that does not need a frame. */
export function Panel({ title, aside, children, className = '', kind = 'plate' }: {
  title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; kind?: 'plate' | 'open'
}) {
  return (
    <section className={`min-w-0 ${kind === 'plate' ? 'rounded-[3px] border border-line bg-soot p-4 sm:p-5' : ''} ${className}`}>
      {title && (
        <header className="mb-4 flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2">
          <h2 className="text-[1.45rem]">{title}</h2>
          <span aria-hidden className="h-px min-w-6 flex-1 bg-line" />
          {aside}
        </header>
      )}
      {children}
    </section>
  )
}

const TONES = {
  primary: 'bg-gold text-smoke hover:bg-gilt font-semibold',
  quiet: 'border border-edge text-bone hover:border-gold hover:bg-raised',
  danger: 'border border-[#c4553f] bg-ember text-[#fff3df] hover:bg-[#a53a2a] font-semibold',
}

export function Button({ tone = 'quiet', busy, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TONES; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-[2px] px-4 py-1.5 transition-[background-color,border-color,transform] duration-150 not-disabled:active:translate-y-px disabled:opacity-45 ${TONES[tone]} ${className}`}>
      {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

/** One choice out of a few, as joined keys. */
export function Keys<T extends string | number>({ label, options, value, onChange, disabled }: {
  label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; disabled?: boolean
}) {
  return (
    <div role="group" aria-label={label} className="flex">
      {options.map(([v, text]) => (
        <button key={v} disabled={disabled} aria-pressed={value === v} onClick={() => onChange(v)}
          className="min-h-10 border border-edge px-4 text-dim transition-colors not-first:border-l-0 first:rounded-l-[2px] last:rounded-r-[2px] not-disabled:hover:bg-raised not-disabled:hover:text-bone disabled:opacity-50 aria-pressed:bg-gold! aria-pressed:font-semibold aria-pressed:text-smoke!">{text}</button>
      ))}
    </div>
  )
}

const LEVELS: Severity[] = ['info', 'low', 'medium', 'high', 'critical']
const SEVERITY: Record<Severity, string> = {
  info: 'text-dim border-line',
  low: 'text-bone border-edge',
  medium: 'text-warn border-warn/50',
  high: 'text-bad border-bad/60',
  critical: 'bg-ember text-[#fff3df] border-[#c4553f]',
}
/** Severity in words, with rising bars as a second sign beside the colour. */
export const SeverityTag = ({ level }: { level: Severity }) => (
  <Tag className={SEVERITY[level]}>
    <svg viewBox="0 0 14 10" width="14" height="10" aria-hidden>{[0, 1, 2, 3].map((i) => <rect key={i} x={i * 3.7} y={7 - i * 2.3} width="2.4" height={3 + i * 2.3} fill="currentColor" opacity={i < LEVELS.indexOf(level) ? 1 : 0.28} />)}</svg>
    {level}
  </Tag>
)

export const Tag = ({ children, className = 'text-dim border-line' }: { children: ReactNode; className?: string }) => (
  <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-2 py-0.5 text-[0.85rem] leading-snug ${className}`}>{children}</span>
)

export const Outcome = ({ accepted, children }: { accepted: boolean; children?: ReactNode }) => (
  <Tag className={accepted ? 'border-ok/50 text-ok' : 'border-bad/60 text-bad'}>
    {accepted ? <CircleCheck size={13} aria-hidden /> : <X size={13} aria-hidden />}{children ?? (accepted ? 'Accepted' : 'Rejected')}
  </Tag>
)

const NOTE = {
  info: ['border-gold', 'text-gold', Info], warn: ['border-warn', 'text-warn', AlertTriangle], bad: ['border-bad', 'text-bad', AlertTriangle], ok: ['border-ok', 'text-ok', CircleCheck],
} as const
export function Note({ tone = 'info', children, className = '' }: { tone?: keyof typeof NOTE; children: ReactNode; className?: string }) {
  const [border, color, Icon] = NOTE[tone]
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`flex gap-3 rounded-[2px] border-l-[3px] px-3.5 py-2.5 ${tone === 'bad' ? 'bg-breach' : 'bg-raised'} ${border} ${className}`}>
      <Icon size={18} className={`mt-0.5 shrink-0 ${color}`} aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="mx-auto max-w-md py-8 text-center text-dim">{children}</p>
export const Loading = ({ what = 'Loading' }: { what?: string }) => (
  <p className="flex flex-col items-center justify-center gap-4 py-14 text-dim" role="status"><Wheel size={44} className="turn text-gold" />{what}…</p>
)

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block cursor-default">
      <span className="mb-1.5 block font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[0.9rem] text-dim">{hint}</span>}
    </label>
  )
}

/** Counts from the last value to the new one. The first value is shown at once, never a made-up run from zero. */
export function Count({ value, digits = 0 }: { value: number; digits?: number }) {
  const out = useRef<HTMLSpanElement>(null)
  const shown = useRef(value)
  const reduced = useReducedMotion()
  useEffect(() => {
    const write = (v: number) => { shown.current = v; if (out.current) out.current.textContent = v.toFixed(digits) }
    if (reduced || shown.current === value) return write(value)
    const run = animate(shown.current, value, { duration: 0.7, ease: [0.22, 1, 0.36, 1], onUpdate: write })
    return () => run.stop()
  }, [value, digits, reduced])
  return <span ref={out} className="num">{shown.current.toFixed(digits)}</span>
}

/** Loads on mount and on reload(); keeps showing old data while refreshing. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<{ data: T | null; error: string }>({ data: null, error: '' })
  const [round, setRound] = useState(0)
  useEffect(() => {
    let current = true
    load().then(
      (data) => current && setState({ data, error: '' }),
      (e) => current && setState((s) => ({ ...s, error: message(e) })),
    )
    return () => { current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, round])
  return { ...state, reload: () => setRound((r) => r + 1) }
}

/** Runs one action at a time and keeps its error for display. */
export function useAction() {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const run = async (name: string, action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(name)
    setError('')
    try {
      await action()
      return true
    } catch (e) {
      setError(message(e))
      return false
    } finally {
      setBusy('')
    }
  }
  return { busy, error, run, setError }
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-[3px] border border-edge border-t-[3px] border-t-gold bg-soot p-6 text-bone shadow-[0_24px_80px_#000c] transition-[opacity,translate] duration-200 ease-iron starting:translate-y-3 starting:opacity-0">
      <h2 id={id} className="mb-4 text-[1.9rem]">{title}</h2>
      {children}
    </dialog>
  )
}

/** Asks for the password again before a sensitive action. */
export function PasswordDialog({ title, children, confirm, danger, onConfirm, onClose }: {
  title: string; children: ReactNode; confirm: string; danger?: boolean; onConfirm: (password: string) => Promise<unknown>; onClose: () => void
}) {
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (await run('confirm', () => onConfirm(password))) onClose()
    else setPassword('')
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <div className="text-dim">{children}</div>
        <Field label="Your password">
          <input type="password" autoComplete="current-password" required autoFocus className="field" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <Note tone="bad">{error}</Note>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" tone={danger ? 'danger' : 'primary'} busy={!!busy}>{confirm}</Button>
        </div>
      </form>
    </Dialog>
  )
}

export const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour12: false })
export const dateTime = (v: string | number) =>
  new Date(v).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium', hour12: false })
export const degrees = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v)}°`)
