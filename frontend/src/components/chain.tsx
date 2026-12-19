import { Check, Lock, Minus, X } from 'lucide-react'
import type { ReactNode } from 'react'

export type LinkState = 'ok' | 'blocked' | 'idle' | 'off' | 'absent'

const NODE: Record<LinkState, string> = {
  ok: 'border-ok bg-smoke text-ok', blocked: 'border-bad bg-ember text-[#fff3df]', idle: 'border-edge bg-smoke text-dim', off: 'border-bad border-dashed bg-smoke text-bad', absent: 'border-edge border-dashed bg-smoke text-dim opacity-60',
}
const PIPE: Record<LinkState, string> = { ok: 'bg-ok/60', blocked: 'bg-bad', idle: 'bg-edge', off: 'bg-line', absent: 'bg-line' }
const TEXT: Record<LinkState, string> = { ok: 'text-ok', blocked: 'text-bad', idle: 'text-dim', off: 'text-bad', absent: 'text-dim' }
const ICON = { ok: Check, blocked: Lock, idle: Minus, off: X, absent: Minus }

/**
 * The line a command travels, drawn as a pipe with gates. Used for the live system and for attack results.
 * A new `pulse` sends one light down the whole line; give it only when the device really carried something out.
 */
export function Chain({ links, label, pulse }: { links: { name: string; state: LinkState; note: ReactNode }[]; label: string; pulse?: number }) {
  return (
    <div className="relative">
      <ol aria-label={label} className="flex max-md:flex-col">
        {links.map((l, i) => {
          const Icon = ICON[l.state]
          return (
            <li key={l.name} className="relative flex min-w-0 flex-1 gap-4 max-md:pb-5 max-md:last:pb-0 md:flex-col md:gap-3 md:pr-4">
              {i < links.length - 1 && <span aria-hidden className={`absolute max-md:bottom-0 max-md:left-[1.05rem] max-md:top-9 max-md:w-[3px] md:left-9 md:right-0 md:top-[1.05rem] md:h-[3px] ${PIPE[links[i + 1].state]}`} />}
              <span aria-hidden className={`relative z-[1] flex size-9 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-300 ${NODE[l.state]}`}><Icon size={16} strokeWidth={2.5} /></span>
              <div className="min-w-0">
                <p className="font-medium leading-snug">{l.name}</p>
                <p className={`text-[0.93rem] leading-snug ${TEXT[l.state]}`}>{l.note}</p>
              </div>
            </li>
          )
        })}
      </ol>
      {pulse !== undefined && <span key={pulse} aria-hidden className="signal pointer-events-none absolute left-0 top-[0.8rem] z-[2] h-[0.6rem] w-24 max-md:hidden" />}
    </div>
  )
}
