import { UserPlus } from 'lucide-react'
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
    <div className="space-y-11">
      {problem && <Note tone="bad">{problem}</Note>}
      <Panel title="Accounts" kind="open" aside={<Button tone="primary" onClick={() => setDialog('create')}><UserPlus size={17} aria-hidden />Add user</Button>}>
        {!users.data ? <Loading /> : (
          <ul className="border-t border-line">
            {users.data.map((u) => (
              <li key={u.id} className={`grid items-center gap-x-6 gap-y-3 border-b border-line py-4 transition-colors hover:bg-soot sm:grid-cols-[3rem_1fr_11rem] sm:px-3 2xl:grid-cols-[3rem_minmax(9rem,1fr)_10rem_11rem_12rem_21rem] ${u.active ? '' : 'text-dim'}`}>
                <span aria-hidden className={`flex size-12 items-center justify-center rounded-t-full border font-head text-[1.6rem] font-semibold max-sm:hidden ${u.role === 'admin' ? 'border-gold text-gilt' : 'border-edge text-dim'}`}>{u.username[0]?.toUpperCase()}</span>
                <p className="min-w-0 break-words text-[1.1rem] font-medium">{u.username}{u.username === me.username && <span className="font-normal text-dim"> (you)</span>}</p>
                <select aria-label={`Role of ${u.username}`} className="field" value={u.role} disabled={!!busy || u.username === me.username} onChange={(e) => update(u, { role: e.target.value as Role })}>
                  {ROLES.map(([r]) => <option key={r} value={r}>{r}</option>)}
                </select>
                <p className="flex flex-wrap gap-1.5 sm:max-2xl:col-start-2"><Tag className={u.active ? 'border-ok/50 text-ok' : 'border-edge text-dim'}>{u.active ? 'Active' : 'Disabled'}</Tag>{u.locked && <Tag className="border-bad/60 text-bad">Locked out</Tag>}</p>
                <p className="leading-tight text-dim">Last login<span className="num block">{u.last_login ? dateTime(u.last_login) : 'Never'}</span></p>
                <div className="flex flex-wrap items-center gap-2 sm:max-2xl:col-span-2 sm:max-2xl:col-start-2 2xl:justify-end">
                  <a className="link mr-2" href={`#audit?actor=${encodeURIComponent(u.username)}`}>Activity</a>
                  {u.username !== me.username && <>
                    <Button onClick={() => setDialog(u)}>Reset password</Button>
                    <Button busy={busy === `user${u.id}`} onClick={() => update(u, { active: !u.active })}>{u.active ? 'Disable' : 'Enable'}</Button>
                  </>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Open sessions" kind="open" aside={<Button onClick={refresh}>Refresh</Button>}>
        {!sessions.data ? <Loading /> : (
          <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {sessions.data.map((s) => (
              <li key={s.id} className={`flex flex-wrap items-center justify-between gap-3 border-l-[3px] bg-soot px-4 py-3 ${s.current ? 'border-gold' : 'border-edge'}`}>
                <div className="min-w-0"><p className="font-medium">{s.username}{s.current && <span className="font-normal text-dim"> (this session)</span>}</p>
                  <p className="num text-dim">Started {dateTime(s.created * 1000)}<br />Last active {dateTime(s.last_seen * 1000)}</p></div>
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
      <form onSubmit={submit} className="space-y-5">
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
