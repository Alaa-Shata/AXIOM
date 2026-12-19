import { expect, test } from 'vitest'
import { matches } from './search'

test('finds modules by the beginning of any word, in any order', () => {
  expect(matches('', 'Audit log')).toBe(true)
  expect(matches('  LOG au', 'Audit log')).toBe(true)
  expect(matches('dit', 'Audit log')).toBe(false)
  expect(matches('audit valve', 'Audit log')).toBe(false)
})
