import { create } from 'zustand'
import { api, whenLoggedOut } from './api'
import type { Alert, AuditEvent, DeviceEvent, SerialLine, Snapshot, User } from './types'

interface State {
  booting: boolean
  bootError: string
  needsSetup: boolean
  user: User | null
  linked: boolean // WebSocket to the backend is up
  snapshot: Snapshot | null
  events: AuditEvent[]
  alerts: Alert[]
  serial: SerialLine[]
  deviceEvent: (DeviceEvent & { at: number }) | null
  boot: () => Promise<void>
  logIn: (user: User) => void
  logOut: () => void
  setSnapshot: (s: Snapshot) => void
}

const CLEARED = { user: null, linked: false, snapshot: null, events: [], alerts: [], serial: [], deviceEvent: null }

export const useStore = create<State>((set, get) => {
  let socket: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined

  const disconnect = () => {
    clearTimeout(retry)
    const old = socket
    socket = null // its close handler then knows not to reconnect
    old?.close()
  }

  const loadHistory = async (user: User) => {
    const [events, alerts, serial] = await Promise.all([
      api<AuditEvent[]>('GET', '/events'),
      api<Alert[]>('GET', '/alerts'),
      user.role === 'admin' ? api<SerialLine[]>('GET', '/device/log') : [],
    ])
    set({ events, alerts, serial })
  }

  const connect = () => {
    const user = get().user
    if (!user) return
    const ws = new WebSocket(`ws://${location.host}/ws`)
    socket = ws
    ws.onopen = () => {
      set({ linked: true })
      loadHistory(user).catch(() => {}) // live messages still arrive
    }
    ws.onmessage = (m) => receive(JSON.parse(m.data))
    ws.onclose = () => {
      if (socket !== ws) return
      set({ linked: false })
      // /me tells an ended session apart from a restarting backend.
      retry = setTimeout(async () => {
        try {
          const me = await api<{ user: User | null }>('GET', '/me')
          if (!me.user) return get().logOut()
          set({ user: me.user })
        } catch { /* backend still away */ }
        connect()
      }, 1500)
    }
  }

  const receive = ({ topic, data }: { topic: string; data: never }) => {
    switch (topic) {
      case 'state': return set({ snapshot: data })
      case 'device': return set({ deviceEvent: { ...(data as DeviceEvent), at: performance.now() } })
      case 'event': return set((s) => ({ events: [data as AuditEvent, ...s.events.filter((e) => e.id !== (data as AuditEvent).id)].slice(0, 100) }))
      case 'alert': return set((s) => ({ alerts: [data as Alert, ...s.alerts.filter((a) => a.id !== (data as Alert).id)].sort((a, b) => b.id - a.id).slice(0, 100) }))
      case 'serial': return set((s) => ({ serial: [...s.serial, data as SerialLine].slice(-500) }))
    }
  }

  whenLoggedOut(() => get().user && get().logOut())

  return {
    booting: true, bootError: '', needsSetup: false, ...CLEARED,
    boot: async () => {
      set({ booting: true, bootError: '' })
      try {
        const me = await api<{ needs_setup: boolean; user: User | null }>('GET', '/me')
        set({ booting: false, needsSetup: me.needs_setup })
        if (me.user) get().logIn(me.user)
      } catch (e) {
        set({ booting: false, bootError: (e as Error).message })
      }
    },
    logIn: (user) => { disconnect(); set({ user, needsSetup: false }); connect() },
    logOut: () => { disconnect(); set(CLEARED) },
    setSnapshot: (snapshot) => set({ snapshot }),
  }
})
