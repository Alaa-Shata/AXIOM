import { AlertTriangle, Loader2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from 'react'
import { message } from '../lib/api'
import type { Severity } from '../lib/types'

export function Panel({ title, aside, children, className = '' }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-[4px] border border-line bg-panel ${className}`}>
      {title && (
        <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
          <h2 className="text-lg leading-tight">{title}</h2>
          {aside}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  )
}

const TONES = {
  primary: 'bg-cyan text-abyss hover:bg-[#6adcf2] font-semibold',
  quiet: 'border border-[#35536f] text-ink hover:bg-raised',
  danger: 'bg-[#c93238] text-white hover:bg-[#dd4349] font-semibold',
}

export function Button({ tone = 'quiet', busy, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TONES; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy}
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-[3px] px-3.5 py-1.5 text-[0.95rem] transition-colors disabled:opacity-45 ${TONES[tone]} ${className}`}>
      {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

const SEVERITY: Record<Severity, string> = {
  info: 'text-dim border-line',
  low: 'text-cyan border-cyan/40',
  medium: 'text-warn border-warn/40',
  high: 'text-bad border-bad/50',
  critical: 'bg-[#c93238] text-white border-[#c93238]',
}
export const SeverityTag = ({ level }: { level: Severity }) => <Tag className={SEVERITY[level]}>{level}</Tag>

export const Tag = ({ children, className = 'text-dim border-line' }: { children: ReactNode; className?: string }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[3px] border px-1.5 py-px text-[0.8rem] ${className}`}>{children}</span>
)

export const Outcome = ({ accepted, children }: { accepted: boolean; children?: ReactNode }) => (
  <Tag className={accepted ? 'border-ok/50 text-ok' : 'border-bad/50 text-bad'}>{children ?? (accepted ? 'Accepted' : 'Rejected')}</Tag>
)

export function Note({ tone = 'info', children, className = '' }: { tone?: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode; className?: string }) {
  const color = { info: 'border-blue/50', warn: 'border-warn/60', bad: 'border-bad/60', ok: 'border-ok/60' }[tone]
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`flex gap-2.5 rounded-[3px] border bg-raised/60 px-3 py-2.5 ${color} ${className}`}>
      {(tone === 'bad' || tone === 'warn') && <AlertTriangle size={18} className={`mt-0.5 shrink-0 ${tone === 'bad' ? 'text-bad' : 'text-warn'}`} aria-hidden />}
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-dim">{children}</p>
export const Loading = ({ what = 'Loading' }: { what?: string }) => (
  <p className="flex items-center justify-center gap-2 py-10 text-dim" role="status"><Loader2 size={18} className="animate-spin" aria-hidden />{what}…</p>
)

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block cursor-default">
      <span className="mb-1 block text-[0.95rem] font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[0.85rem] text-dim">{hint}</span>}
    </label>
  )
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
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-[4px] border border-[#35536f] bg-panel p-5 text-ink">
      <h2 id={id} className="mb-3 text-2xl">{title}</h2>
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
      <form onSubmit={submit} className="space-y-4">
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
