import type { ReactNode } from 'react'

export type LinkState = 'ok' | 'blocked' | 'idle' | 'off' | 'absent'

const BOX: Record<LinkState, string> = {
  ok: 'border-ok/60', blocked: 'border-bad bg-[#3a1015]', idle: 'border-line', off: 'border-bad/60 border-dashed', absent: 'border-line border-dashed opacity-60',
}
const LINE: Record<LinkState, string> = { ok: 'bg-ok/70', blocked: 'bg-bad', idle: 'bg-line', off: 'bg-line', absent: 'bg-line' }

/** A left-to-right path that a command travels. Used for the live system and for attack results. */
export function Chain({ links, label }: { links: { name: string; state: LinkState; note: ReactNode }[]; label: string }) {
  return (
    <ol aria-label={label} className="flex max-md:flex-col">
      {links.map((l, i) => (
        <li key={l.name} className="flex min-w-0 flex-1 max-md:flex-col md:items-center">
          {i > 0 && <span aria-hidden className={`shrink-0 max-md:ml-6 max-md:h-3 max-md:w-0.5 md:h-0.5 md:w-5 ${LINE[l.state]}`} />}
          <div className={`min-w-0 flex-1 self-stretch rounded-[4px] border bg-raised/50 px-3 py-2 ${BOX[l.state]}`}>
            <p className="font-medium leading-snug">{l.name}</p>
            <p className={`text-[0.88rem] leading-snug ${l.state === 'ok' ? 'text-ok' : l.state === 'blocked' || l.state === 'off' ? 'text-bad' : 'text-dim'}`}>{l.note}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}
