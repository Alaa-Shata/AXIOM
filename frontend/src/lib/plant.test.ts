import { expect, test } from 'vitest'
import { impactOf, settled, steady, stepProcess, supplyOf } from './plant'
import type { AttackStep } from './types'

test('flow rises with the valve angle and stops when it is closed', () => {
  expect(steady(0).flow).toBe(0)
  for (let a = 1; a <= 90; a++) expect(steady(a).flow).toBeGreaterThan(steady(a - 1).flow)
  expect(steady(90).flow).toBeCloseTo(120)
  expect(steady(90, false).flow).toBe(0)
  expect([0, 25, 45, 90].map((a) => supplyOf(steady(a).network))).toEqual(['interrupted', 'low', 'supplied', 'supplied'])
})

test('the process settles and the reservoir stays inside its walls', () => {
  let p = settled(45)
  for (let i = 0; i < 4000; i++) p = stepProcess(p, 90, true, 0.1)
  expect(p.flow).toBeCloseTo(120)
  expect(p.level).toBeCloseTo(settled(90).level, 1)
  for (let i = 0; i < 4000; i++) p = stepProcess(p, 0, false, 1)
  expect(p.flow).toBeCloseTo(0)
  expect(p.level).toBeLessThanOrEqual(100)
})

const step = (before: number, after: number, accepted: boolean, hostile = true): AttackStep =>
  ({ title: '', sent: '', hostile, accepted, layer: '', response: '', before, after, effect: '' })

test('the impact follows from what the engine accepted, not from the version', () => {
  expect(impactOf([step(45, 45, false)]).moved).toBe(false)
  expect(impactOf([step(45, 90, true, false)]).moved).toBe(false) // the operator's own command is no attack
  expect(impactOf([step(45, 90, true)])).toMatchObject({ moved: true, supply: 'supplied' })
  expect(impactOf([step(45, 90, true), step(90, 45, true), step(45, 0, true)])).toMatchObject({ flowAfter: 0, supply: 'interrupted' })
})
