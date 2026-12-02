import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sideImpact } from '../src/lib/trade/deadlineImpact.js'

const salaries = { 1: 5_000_000, 2: 1_000_000 }
const wars = { 1: 2.25, 2: 0.4, 3: -0.1 }
const lookups = { salaryOf: (id) => salaries[id] ?? null, warOf: (id) => wars[id] ?? null }

test('a club gains what it receives, less what it sends', () => {
  const side = { receives: [{ playerId: 1 }], sends: [{ playerId: 2 }, { playerId: 3 }] }
  assert.deepEqual(sideImpact(side, lookups), { payrollUsd: 4_000_000, payrollUnknown: 1, war: 2, warUnknown: 0 })
})

test('a player with no figure is counted as unknown, never as zero', () => {
  const side = { receives: [{ playerId: 9 }], sends: [] }
  assert.deepEqual(sideImpact(side, lookups), { payrollUsd: 0, payrollUnknown: 1, war: 0, warUnknown: 1 })
})

test('a side with no lists still values', () => {
  assert.deepEqual(sideImpact({}, lookups), { payrollUsd: 0, payrollUnknown: 0, war: 0, warUnknown: 0 })
})

test('a minor leaguer with no figure counts as zero, not unknown', () => {
  const side = { receives: [{ playerId: 9, isMlb: false }], sends: [{ playerId: 2 }] }
  assert.deepEqual(sideImpact(side, lookups), { payrollUsd: -1_000_000, payrollUnknown: 0, war: -0.4, warUnknown: 0 })
})
