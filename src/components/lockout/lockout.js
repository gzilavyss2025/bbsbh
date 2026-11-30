import { daysBetween } from '../../lib/time/seasonPhase.js'

// THE LOCKOUT FACTS, hand-set (Gary, 2026-11-30). MLB's API has no labor feed,
// so these change by hand when the news does. Opening Day is not here: it comes
// off MLB's own season row, so a delayed season moves the card with it.
export const LOCKOUT = {
  cbaExpires: '2026-12-01',
  // true once a lockout is announced; the headline then says "Lockout".
  lockedOut: false,
  // Gary's headline for the photo (2026-11-30); null falls back to the CBA countdown.
  headline: 'Owners lock out players',
  // One plain line Gary supplies; null shows no status line.
  status: null,
  // The 2021-22 lockout, Dec 2, 2021 to Mar 10, 2022.
  lastLockoutDays: 99,
}

// What the card says on `today`, or null once Opening Day has come.
export function lockoutView(today, openingDay, facts = LOCKOUT) {
  const sinceExpiry = daysBetween(facts.cbaExpires, today)
  if (sinceExpiry == null) return null
  const toOpening = daysBetween(today, openingDay)
  if (toOpening != null && toOpening <= 0) return null

  let headline
  if (facts.headline) headline = { lead: facts.headline, mark: '' }
  else if (sinceExpiry < -1) headline = { lead: 'CBA expires in', mark: `${-sinceExpiry} days` }
  else if (sinceExpiry === -1) headline = { lead: 'CBA expires', mark: 'tomorrow' }
  else if (sinceExpiry === 0) headline = { lead: 'CBA expires', mark: 'today' }
  else headline = { lead: `${facts.lockedOut ? 'Lockout' : 'CBA expired'} · Day`, mark: String(sinceExpiry) }

  // The bar runs from expiry to Opening Day; the tick marks the last lockout.
  const span = daysBetween(facts.cbaExpires, openingDay)
  const bar = span > 0
    ? {
        fill: Math.min(1, Math.max(0, sinceExpiry / span)),
        tick: Math.min(1, facts.lastLockoutDays / span),
        day: Math.max(0, sinceExpiry),
        span,
      }
    : null

  return { headline, toOpening, bar, status: facts.status }
}
