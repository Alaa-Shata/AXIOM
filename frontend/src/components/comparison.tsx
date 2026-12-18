import { motion } from 'framer-motion'
import type { Comparison as Data } from '../lib/types'
import { dateTime, Outcome } from './ui'

/** Every attack against every version. The bars above the columns are the share of attacks that version stopped. */
export function Comparison({ data }: { data: Data }) {
  const all = data.rows.length
  return (
    <>
      <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison of the three versions">
        <table className="w-full min-w-[42rem] text-left">
          <thead>
            <tr className="align-bottom">
              <th className="w-1/4 pb-4 pr-4 font-medium text-dim">Attack</th>
              {[1, 2, 3].map((v) => (
                <th key={v} className="pb-4 pr-5 font-normal">
                  <span className="fig text-[2.6rem]">V{v}</span>
                  <span className="mt-1 block text-dim">stopped {data.blocked[v]} of {all}</span>
                  <span aria-hidden className="mt-2 flex gap-[3px]">
                    {Array.from({ length: all }, (_, i) => (
                      <motion.span key={i} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: v * 0.12 + i * 0.04, duration: 0.3 }}
                        className={`h-3 flex-1 origin-bottom ${i < data.blocked[v] ? 'bg-[#3f9c7c]' : 'border border-[#d2553a]'}`} />
                    ))}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.attack} className="border-t border-line align-top transition-colors hover:bg-raised/50">
                <td className="py-3 pr-4 font-medium">{r.title}</td>
                {r.results.map((x) => (
                  <td key={x.version} className="py-3 pr-5">
                    <Outcome accepted={x.blocked}>{x.blocked ? 'Stopped' : 'Got through'}</Outcome>
                    <span className="mt-1 block text-[0.92rem] text-dim">{x.blocked ? x.layers.join(', ') : `${x.got_through} of ${x.attempts} attempts`}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-dim">Last run {dateTime(data.ts)} by {data.by}, in the sandbox.</p>
    </>
  )
}
