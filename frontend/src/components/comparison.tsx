import type { Comparison as Data } from '../lib/types'
import { dateTime, Tag } from './ui'

export function Comparison({ data }: { data: Data }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left">
        <thead>
          <tr className="align-bottom">
            <th className="pb-3 pr-3 font-medium text-dim">Attack</th>
            {[1, 2, 3].map((v) => (
              <th key={v} className="pb-3 pr-3 font-normal"><span className="font-head text-2xl font-semibold">V{v}</span><span className="block text-[0.9rem] text-dim">stopped {data.blocked[v]} of {data.rows.length}</span></th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {data.rows.map((r) => (
            <tr key={r.attack} className="align-top">
              <td className="py-2.5 pr-3 font-medium">{r.title}</td>
              {r.results.map((x) => (
                <td key={x.version} className="py-2.5 pr-3">
                  <Tag className={x.blocked ? 'border-ok/50 text-ok' : 'border-bad bg-[#3a1015] text-bad'}>{x.blocked ? 'Stopped' : 'Got through'}</Tag>
                  <span className="mt-0.5 block text-[0.88rem] text-dim">{x.blocked ? x.layers.join(', ') : `${x.got_through} of ${x.attempts} attempts`}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[0.9rem] text-dim">Last run {dateTime(data.ts)} by {data.by}, in the sandbox.</p>
    </div>
  )
}
