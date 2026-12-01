import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lockoutView } from '../src/components/lockout/lockout.js'

const facts = { headline: null, cbaExpires: '2026-12-01', lockedOut: false, status: null, lastLockoutDays: 99 }
const OD = '2027-03-24'

test('the day before expiry says tomorrow and counts to Opening Day', () => {
  const v = lockoutView('2026-11-30', OD, facts)
  assert.deepEqual(v.headline, { lead: 'CBA expires', mark: 'tomorrow' })
  assert.equal(v.toOpening, 114)
  assert.equal(v.lockedOutDays, 0)
})

test('after expiry it counts days, and says Lockout once one is announced', () => {
  assert.deepEqual(lockoutView('2027-01-15', OD, facts).headline, { lead: 'CBA expired · Day', mark: '45' })
  const locked = lockoutView('2027-01-15', OD, { ...facts, lockedOut: true })
  assert.equal(locked.headline.lead, 'Lockout · Day')
})

test('earlier days count down to expiry', () => {
  assert.deepEqual(lockoutView('2026-11-20', OD, facts).headline, { lead: 'CBA expires in', mark: '11 days' })
})

test('the card is gone on Opening Day', () => {
  assert.equal(lockoutView(OD, OD, facts), null)
})

test('no Opening Day known: no countdown', () => {
  assert.equal(lockoutView('2026-11-30', undefined, facts).toOpening, null)
})

test('an expired CBA with no lockout counts no days locked out', () => {
  assert.equal(lockoutView('2026-12-15', OD, facts).lockedOutDays, 0)
  assert.equal(lockoutView('2026-12-15', OD, { ...facts, lockedOut: true }).lockedOutDays, 14)
})

test('a hand-set headline replaces the countdown wording', () => {
  assert.equal(lockoutView('2026-11-30', OD, { ...facts, headline: 'Owners lock out players' }).headline.lead, 'Owners lock out players')
})
