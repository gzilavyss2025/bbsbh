// What a completed deadline trade did to each club, in the trade's season:
// season pay (the salaries it took on, less those it sent away) and season WAR
// (the WAR of the players it got, less those it gave up). Both are whole-season
// figures, games before the trade included, and the card labels them so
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
export function sideImpact(side, { salaryOf, warOf, minSalary = 0 }) {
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
    payrollUsd += sign * (pay ?? 0)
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
