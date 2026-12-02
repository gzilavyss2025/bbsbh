import { daysBetween } from '../../lib/time/seasonPhase.js'

// THE LOCKOUT FACTS, hand-set (Gary, 2026-11-30). MLB's API has no labor feed,
// so these change by hand when the news does. Opening Day is not here: it comes
// off MLB's own season row, so a delayed season moves the card with it.
export const LOCKOUT = {
  cbaExpires: '2026-12-01',
  // true once a lockout is announced; the headline then says "Lockout".
  lockedOut: true, // began 12:01 a.m. ET Dec 2, 2026
  // Gary's headline for the photo; null counts the days (Gary, 2026-12-02: "Lockout · Day N").
  headline: null,
  // One plain line Gary supplies; null shows no status line.
  status: 'Locked out since Dec. 2 over a salary cap. MLB signings and trades frozen; no talks set.',
  // The 2021-22 lockout, Dec 2, 2021 to Mar 10, 2022.
  lastLockoutDays: 99,
  lastLockoutEnded: '2022-03-10',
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

  // Days locked out count only once a lockout is announced; an expired CBA
  // with talks going on is not a lockout.
  const lockedOutDays = facts.lockedOut ? Math.max(0, sinceExpiry) : 0

  return { headline, toOpening, lockedOutDays, status: facts.status }
}
