import { expect, test } from 'vitest'
import { indicatorsAt, rampStep } from './indicators'

const off = { green: false, red: false, buzzer: false }

// Same numbers as docs/PROTOCOL.md section 5 and tests/firmware/test_firmware.py.
test('accepted commands light green for 800 ms', () => {
  expect(indicatorsAt('accepted', 799, false, Infinity)).toEqual({ ...off, green: true })
  expect(indicatorsAt('accepted', 800, false, Infinity)).toEqual(off)
})

test.each(['rejected', 'alert'] as const)('%s shows red for 800 ms and buzzes for 300 ms', (kind) => {
  expect(indicatorsAt(kind, 299, false, Infinity)).toEqual({ green: false, red: true, buzzer: true })
  expect(indicatorsAt(kind, 300, false, Infinity)).toEqual({ ...off, red: true })
  expect(indicatorsAt(kind, 800, false, Infinity)).toEqual(off)
})

test('lockdown keeps red on, pulses the buzzer for 10 s and never shows green', () => {
  expect(indicatorsAt('lockdown', 100, true, 1100)).toEqual({ green: false, red: true, buzzer: true })
  expect(indicatorsAt('lockdown', 100, true, 1200)).toEqual({ ...off, red: true })
  expect(indicatorsAt('lockdown', 11000, true, 11000)).toEqual({ ...off, red: true })
  expect(indicatorsAt('accepted', 10, true, Infinity)).toEqual({ ...off, red: true })
})

test('the drawing moves 1 degree per 5 ms, straight to the target', () => {
  expect(rampStep(0, 90, 5)).toBe(1)
  expect(rampStep(90, 30, 50)).toBe(80)
  expect(rampStep(89.5, 90, 100)).toBe(90)
  expect(rampStep(45, 45, 100)).toBe(45)
})
