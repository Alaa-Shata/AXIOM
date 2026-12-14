// A small teaching model of the water line, not a hydraulic simulator and never a measurement.
// Pump pressure is used up by the pump itself, the valve and the network, each growing with flow squared.
import type { AttackStep } from './types'

const SHUTOFF_BAR = 6
const K_PUMP = 1.2
const K_VALVE = 0.6
const K_NETWORK = 4.2
export const NOMINAL_FLOW = 120 // m³/h with the valve fully open
/** Where the sandbox facility starts, so that every version meets the same conditions. */
export const NORMAL_ANGLE = 45

export interface Process { level: number; flow: number; header: number; network: number }
export type Supply = 'supplied' | 'low' | 'interrupted'

/** Share of the pipe that a quarter-turn disc leaves open. */
export const opening = (angle: number) => 1 - Math.cos((angle * Math.PI) / 180)

/** Flow and pressures once the line has settled at this valve angle. */
export function steady(angle: number, pump = true): Omit<Process, 'level'> {
  const open = opening(angle)
  const q = pump && open > 0 ? Math.sqrt(SHUTOFF_BAR / (K_PUMP + K_VALVE / open ** 2 + K_NETWORK)) : 0
  return { flow: q * NOMINAL_FLOW, header: pump ? SHUTOFF_BAR - K_PUMP * q * q : 0.6, network: K_NETWORK * q * q }
}

export const settled = (angle: number): Process => {
  const s = steady(angle)
  return { ...s, level: 96 * (1 - s.flow / 240) }
}

/** Advances the model. The reservoir refills faster the emptier it is; time is compressed. */
export function stepProcess(p: Process, angle: number, pump: boolean, seconds: number): Process {
  const goal = steady(angle, pump)
  const k = 1 - Math.exp(-seconds / 0.7)
  const flow = p.flow + (goal.flow - p.flow) * k
  const refill = 240 * Math.max(0, 1 - p.level / 96)
  return {
    flow,
    header: p.header + (goal.header - p.header) * k,
    network: p.network + (goal.network - p.network) * k,
    level: Math.min(100, Math.max(0, p.level + (refill - flow) * 0.0104 * seconds)),
  }
}

export const supplyOf = (network: number): Supply => (network < 0.3 ? 'interrupted' : network < 1.5 ? 'low' : 'supplied')
export const SUPPLY_TEXT: Record<Supply, string> = { supplied: 'Homes supplied', low: 'Low pressure in homes', interrupted: 'Supply interrupted' }

export interface Impact { moved: boolean; severe: boolean; flowBefore: number; flowAfter: number; supply: Supply; text: string }

/** What the hostile steps that really got through would do to the water line. Takes the engine's results as they are. */
export function impactOf(steps: AttackStep[]): Impact {
  const start = steps[0]?.before ?? 0
  const moves = steps.filter((s) => s.hostile && s.accepted && s.before !== null && s.after !== null && s.before !== s.after)
  const flow = (angle: number) => steady(angle).flow
  if (!moves.length) {
    const f = flow(start)
    const through = steps.some((s) => s.hostile && s.accepted)
    return { moved: false, severe: false, flowBefore: f, flowAfter: f, supply: supplyOf(steady(start).network),
      text: through ? 'A hostile command was accepted but did not change the valve target.' : 'No hostile command changed the valve target, so the attack had no effect on the water line.' }
  }
  // The most serious moment: an interruption first, otherwise the largest change of flow.
  const rank = (s: AttackStep) => (flow(s.after!) < 1 ? 1e6 : 0) + Math.abs(flow(s.after!) - flow(s.before!))
  const worst = moves.reduce((a, b) => (rank(b) > rank(a) ? b : a))
  const [a, b] = [flow(worst.before!), flow(worst.after!)]
  const text = b < 1 ? `Water distribution stops: flow falls from ${Math.round(a)} to 0 m³/h.`
    : b > a ? `Abnormal flow: the valve moves from ${worst.before}° to ${worst.after}° and flow rises from ${Math.round(a)} to ${Math.round(b)} m³/h without a valid order.`
      : `Flow falls from ${Math.round(a)} to ${Math.round(b)} m³/h without a valid order.`
  return { moved: true, severe: true, flowBefore: a, flowAfter: b, supply: supplyOf(steady(worst.after!).network), text }
}
