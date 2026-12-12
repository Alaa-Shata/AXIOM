import { useState, type FormEvent } from 'react'
import { Button, dateTime, Dialog, Field, Loading, Note, Panel, Tag, useAction, useLoad } from '../components/ui'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import type { Account, LoginSession, Role } from '../lib/types'

const ROLES: [Role, string][] = [['guest', 'Guest: can only watch'], ['operator', 'Operator: controls the valve'], ['admin', 'Administrator: full access']]

export default function Users() {
  const me = useStore((s) => s.user!)
  const users = useLoad(() => api<Account[]>('GET', '/users'))
  const sessions = useLoad(() => api<LoginSession[]>('GET', '/sessions'))
  const [dialog, setDialog] = useState<'create' | Account | null>(null)
  const { busy, error, run } = useAction()
  const refresh = () => { users.reload(); sessions.reload() }
  const update = async (u: Account, change: Partial<Account>) => { await run(`user${u.id}`, () => api('PATCH', `/users/${u.id}`, change)); refresh() }
  const problem = error || users.error || sessions.error

  return (
    <div className="space-y-4">
      {problem && <Note tone="bad">{problem}</Note>}
      <Panel title="Accounts" aside={<Button tone="primary" onClick={() => setDialog('create')}>Add user</Button>}>
        {!users.data ? <Loading /> : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left">
              <thead className="text-[0.88rem] text-dim"><tr>{['User', 'Role', 'State', 'Last login', ''].map((h) => <th key={h} className="pb-2 pr-3 font-medium">{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {users.data.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-3 font-medium">{u.username}{u.username === me.username && <span className="text-dim"> (you)</span>}</td>
                    <td className="pr-3">
                      <select aria-label={`Role of ${u.username}`} className="field w-auto! py-1!" value={u.role} disabled={!!busy || u.username === me.username} onChange={(e) => update(u, { role: e.target.value as Role })}>
                        {ROLES.map(([r]) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </td>
                    <td className="space-x-1 pr-3"><Tag className={u.active ? 'border-ok/50 text-ok' : 'border-line text-dim'}>{u.active ? 'Active' : 'Disabled'}</Tag>{u.locked && <Tag className="border-bad/50 text-bad">Locked out</Tag>}</td>
                    <td className="num pr-3 text-[0.9rem] text-dim">{u.last_login ? dateTime(u.last_login) : 'Never'}</td>
                    <td className="space-x-2 whitespace-nowrap text-right">
                      <a className="mr-2 text-cyan underline-offset-4 hover:underline" href={`#audit?actor=${encodeURIComponent(u.username)}`}>Activity</a>
                      {u.username !== me.username && <>
                        <Button onClick={() => setDialog(u)}>Reset password</Button>
                        <Button busy={busy === `user${u.id}`} onClick={() => update(u, { active: !u.active })}>{u.active ? 'Disable' : 'Enable'}</Button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Open sessions" aside={<Button onClick={refresh}>Refresh</Button>}>
        {!sessions.data ? <Loading /> : (
          <ul className="divide-y divide-line">
            {sessions.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0"><p className="font-medium">{s.username}{s.current && <span className="text-dim"> (this session)</span>}</p>
                  <p className="truncate text-[0.88rem] text-dim">Started {dateTime(s.created * 1000)}, last active {dateTime(s.last_seen * 1000)}</p></div>
                {!s.current && <Button busy={busy === s.id} onClick={async () => { await run(s.id, () => api('DELETE', `/sessions/${s.id}`)); refresh() }}>End session</Button>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {dialog && <AccountDialog account={dialog === 'create' ? null : dialog} onClose={() => { setDialog(null); refresh() }} />}
    </div>
  )
}

/** Creates an account, or resets the password of the given one. */
function AccountDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('operator')
  const { busy, error, run } = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const save = () => (account ? api('PATCH', `/users/${account.id}`, { password }) : api('POST', '/users', { username, password, role }))
    if (await run('save', save)) onClose()
  }
  return (
    <Dialog title={account ? `Reset password for ${account.username}` : 'Add user'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {!account && <>
          <Field label="Username"><input className="field" required autoCapitalize="none" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
          <Field label="Role"><select className="field" value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map(([r, text]) => <option key={r} value={r}>{text}</option>)}</select></Field>
        </>}
        <Field label="New password" hint={account ? 'This logs the user out everywhere.' : 'At least 10 characters. The user can change it later.'}>
          <input className="field" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <Note tone="bad">{error}</Note>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" tone="primary" busy={!!busy}>{account ? 'Reset password' : 'Add user'}</Button></div>
      </form>
    </Dialog>
  )
}
