export type Role = 'admin' | 'operator' | 'guest'
export type Version = 1 | 2 | 3
export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical'

export interface User { username: string; role: Role }

export interface DeviceState {
  mode: 'simulation' | 'live'
  status: 'connected' | 'connecting' | 'disconnected' | 'lost' | 'error'
  error: string
  port: string | null
  version: Version
  demo_profile: boolean
  firmware: string | null
  device_id: string | null
  requested: number | null
  acknowledged: number | null
  output: number | null
  device_locked: boolean | null
  acknowledged_at: string | null
  measured: null
}

export interface Snapshot {
  device: DeviceState
  lockdown: { active: boolean; reason: string; actor: string; since: string | null; device_confirmed: boolean }
  threat: { level: 'normal' | 'elevated' | 'high' | 'critical'; score: number; window_s: number }
  operator_max: number
}

/** Something the device itself answered; drives LEDs, buzzer and current animation. */
export interface DeviceEvent {
  kind: 'accepted' | 'rejected' | 'alert' | 'lockdown'
  command: string
  code: string
  target: number | null
  source: 'simulation' | 'live'
}

export interface AuditEvent {
  id: number; ts: string; source: string; category: string; severity: Severity; actor: string
  command: string; result: string; reason: string; layer: string; detail: Record<string, unknown>; hash: string
}

export interface Alert {
  id: number; ts: string; rule: string; severity: Severity; title: string; detail: string; acknowledged_by: string | null
}

export interface SerialLine { ts: string; dir: 'tx' | 'rx' | 'sys'; line: string; source: string }

export interface CommandResult {
  accepted: boolean; command: string; layer: string; reason: string; code: string; target: number | null; passed: string[]
}

export interface AttackInfo { id: string; title: string; summary: string; goal: string }

export interface AttackStep {
  title: string; sent: string; hostile: boolean; accepted: boolean; layer: string; response: string
  before: number | null; after: number | null; effect: string
}

export interface AttackRun {
  attack: string; title: string; goal: string; version: Version; source: string; ts: string; blocked: boolean
  attempts: number; got_through: number; layers: string[]; steps: AttackStep[]
  alerts: { rule: string; severity: Severity; title: string; detail: string; lockdown: boolean }[]
}

export interface Comparison {
  ts: string; by: string; blocked: Record<string, number>
  rows: { attack: string; title: string; results: { version: Version; blocked: boolean; attempts: number; got_through: number; layers: string[] }[] }[]
}

export interface Rule {
  title: string; threshold: number; window_s: number; severity: Severity; lockdown: boolean; enabled: boolean; distinct?: boolean
}

export interface Analytics {
  hours: number; events: number
  timeline: { t: string; accepted: number; rejected: number; threats: number; login_failures: number }[]
  commands: { accepted: number; rejected: number }
  logins: { success: number; failed: number; blocked: number }
  severity: Record<Severity, number>
  offences: { category: string; label: string; count: number }[]
  attacks: { attack: string; blocked: number; got_through: number }[]
  comparison: Comparison | null
}

export interface Account {
  id: number; username: string; role: Role; active: boolean; created_at: string; last_login: string | null; locked: boolean
}
export interface LoginSession { id: string; username: string; created: number; last_seen: number; client: string; current: boolean }
