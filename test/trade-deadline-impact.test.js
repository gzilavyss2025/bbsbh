import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sideImpact, leagueMinimum } from '../src/lib/trade/deadlineImpact.js'

const salaries = { 1: 5_000_000, 2: 1_000_000 }
const wars = { 1: 2.25, 2: 0.4, 3: -0.1 }
const lookups = { salaryOf: (id) => salaries[id] ?? null, warOf: (id) => wars[id] ?? null, minSalary: 700_000 }

test('a club gains what it receives, less what it sends; a missing MLB salary is the league minimum', () => {
  const side = { receives: [{ playerId: 1 }], sends: [{ playerId: 2 }, { playerId: 3 }] }
  assert.deepEqual(sideImpact(side, lookups), { payrollUsd: 3_300_000, payrollEstimated: 1, war: 2, warUnknown: 0 })
})

test('a missing WAR is counted as unknown, never as zero', () => {
  const side = { receives: [{ playerId: 9 }], sends: [] }
  assert.deepEqual(sideImpact(side, lookups), { payrollUsd: 700_000, payrollEstimated: 1, war: 0, warUnknown: 1 })
})

test('a side with no lists still values', () => {
  assert.deepEqual(sideImpact({}, lookups), { payrollUsd: 0, payrollEstimated: 0, war: 0, warUnknown: 0 })
})

test('a minor leaguer with no figure counts as zero, not unknown or estimated', () => {
  const side = { receives: [{ playerId: 9, isMlb: false }], sends: [{ playerId: 2 }] }
  assert.deepEqual(sideImpact(side, lookups), { payrollUsd: -1_000_000, payrollEstimated: 0, war: -0.4, warUnknown: 0 })
})

test('the league minimum follows the season', () => {
  assert.equal(leagueMinimum(2021), 570_500)
  assert.equal(leagueMinimum(2026), 780_000)
})
