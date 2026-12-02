// What a completed deadline trade did to each club, in the trade's season:
// pay (the salaries it took on, less those it sent away) and WAR (the players
// it got, less those it gave up). Pay is prorated to the part of the regular
// season left after the trade (`payShare`, from seasonShareLeft): a club takes
// on a player's salary only from the day he joins. WAR stays the full season,
// games for the old club included, and the card labels it "Full-season WAR"
// (TradeCard.jsx).
//
// Built by scripts/gen-trade-deadline.mjs from the repo's own stores —
// salaries from contracts-history, WAR from war-history (or war.json for the
// newest season) — so a past trade is valued as it stood that year, never by
// today's rosters (the trade simulator's job). Years of control and the 40-man
// count are left out: the repo has no reliable record of either for a past
// season.
//
// A major leaguer with no salary on record is almost always a pre-arbitration
// player on about the league minimum, so he is counted at that season's
// minimum (`minSalary`) and the total is flagged as estimated. A missing WAR
// has no such stand-in: he is left out and counted in `warUnknown`. A minor
// leaguer (`isMlb: false`) has no MLB salary or WAR at all, so his zero is real.
export function sideImpact(side, { salaryOf, warOf, minSalary = 0, payShare = 1 }) {
  const players = (list) => list ?? []
  let payrollUsd = 0
  let payrollEstimated = 0
  let war = 0
  let warUnknown = 0
  const add = (p, sign) => {
    const mlb = p.isMlb !== false
    let pay = salaryOf(p.playerId)
    if (pay == null && mlb) {
      pay = minSalary
      payrollEstimated += 1
    }
    payrollUsd += sign * Math.round((pay ?? 0) * payShare)
    const w = warOf(p.playerId)
    if (w != null) war += sign * w
    else if (mlb) warUnknown += 1
  }
  for (const p of players(side.receives)) add(p, 1)
  for (const p of players(side.sends)) add(p, -1)
  return { payrollUsd, payrollEstimated, war: Math.round(war * 10) / 10, warUnknown }
}

// MLB's minimum salary by season (the 2017 and 2022 CBAs). The trade
// simulator's VALUE.minSalary (value.js) is the current year's.
const MINIMUM = { 2021: 570_500, 2022: 700_000, 2023: 720_000, 2024: 740_000, 2025: 760_000, 2026: 780_000 }
export function leagueMinimum(year) {
  return MINIMUM[year] ?? MINIMUM[2026]
}

// Each regular season's first and last day, from statsapi's
// /api/v1/seasons?sportId=1&season=YYYY (read 2026-12-02). The 2024 and 2025
// openers are the Seoul and Tokyo series.
const REGULAR_SEASON = {
  2021: ['2021-04-01', '2021-10-03'],
  2022: ['2022-04-07', '2022-10-05'],
  2023: ['2023-03-30', '2023-10-02'],
  2024: ['2024-03-20', '2024-09-30'],
  2025: ['2025-03-18', '2025-09-28'],
  2026: ['2026-03-25', '2026-09-27'],
}
const DAY = 86_400_000
const dayOf = (iso) => Date.parse(`${iso}T00:00:00Z`) / DAY
// The share of the regular season from `date` (counted) to its last day
// (counted): 1 before opening day, 0 after the last day. A season not in the
// table answers 1, so its pay stays whole rather than guessed.
export function seasonShareLeft(year, date) {
  const span = REGULAR_SEASON[year]
  if (!span) return 1
  const [start, end] = span.map(dayOf)
  const total = end - start + 1
  const left = end - Math.max(dayOf(date), start) + 1
  return Math.min(1, Math.max(0, left / total))
}
