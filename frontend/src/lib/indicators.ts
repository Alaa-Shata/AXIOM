import { useEffect, useState } from 'react'
import { useStore } from './store'
import type { DeviceEvent } from './types'

// Timing table from docs/PROTOCOL.md, section 5.
export const LED_MS = 800
const BUZZ_MS = 300
const LOCK_BUZZ_MS = 10_000

export interface Indicators { green: boolean; red: boolean; buzzer: boolean }

/** What the LEDs and buzzer do, `age` ms after the last device event. */
export function indicatorsAt(kind: DeviceEvent['kind'] | null, age: number, locked: boolean, lockAge: number): Indicators {
  const pulsing = age < LED_MS
  const refused = kind === 'rejected' || kind === 'alert'
  return {
    green: kind === 'accepted' && pulsing && !locked,
    red: locked || (refused && pulsing),
    buzzer: (refused && age < BUZZ_MS) || (locked && lockAge < LOCK_BUZZ_MS && lockAge % 1000 < 200),
  }
}

const same = (a: Indicators, b: Indicators) => a.green === b.green && a.red === b.red && a.buzzer === b.buzzer

export function useIndicators(): Indicators {
  const event = useStore((s) => s.deviceEvent)
  const locked = useStore((s) => s.snapshot?.device.device_locked === true && s.snapshot.device.status === 'connected')
  const connected = useStore((s) => s.snapshot?.device.status === 'connected')
  const [state, setState] = useState<Indicators>({ green: false, red: false, buzzer: false })

  useEffect(() => {
    // A lock that was already on when the page opened has finished buzzing.
    const lockStart = event?.kind === 'lockdown' ? event.at : -Infinity
    const update = () => {
      const now = performance.now()
      const next = connected
        ? indicatorsAt(event?.kind ?? null, event ? now - event.at : Infinity, locked, now - lockStart)
        : { green: false, red: false, buzzer: false }
      setState((old) => (same(old, next) ? old : next))
    }
    update()
    const timer = setInterval(update, 50)
    const stop = setTimeout(() => clearInterval(timer), LOCK_BUZZ_MS + 500)
    return () => { clearInterval(timer); clearTimeout(stop) }
  }, [event, locked, connected])

  return state
}

/**
 * Moves the drawing to the acknowledged target. The firmware writes the target pulse at once and the
 * servo turns at its own speed, so 5 ms per degree is a typical speed, not a measurement.
 */
export function rampStep(current: number, target: number, ms: number): number {
  const step = ms / 5
  return Math.abs(target - current) <= step ? target : current + Math.sign(target - current) * step
}

export function useRampedAngle(target: number | null): { angle: number; moving: boolean } {
  const [angle, setAngle] = useState(target ?? 0)
  useEffect(() => {
    if (target === null) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setAngle(target); return }
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const elapsed = now - last
      last = now
      let done = false
      setAngle((a) => {
        const next = rampStep(a, target, elapsed)
        done = next === target
        return next
      })
      if (!done) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target])
  return { angle, moving: target !== null && angle !== target }
}
