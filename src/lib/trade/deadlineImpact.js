// What a completed deadline trade did to each club, at the trade's own season:
// payroll (the season salaries it took on, less those it sent away) and WAR
// (the season WAR of the players it got, less those it gave up). The trade
// deadline card shows one strip per club (TradeCard.jsx).
//
// Built by scripts/gen-trade-deadline.mjs from the repo's own stores —
// salaries from contracts-history, WAR from war-history — so a past trade is
// valued as it stood that year, never by today's rosters (the trade
// simulator's job). Years of control and the 40-man count are left out: the
// repo has no reliable record of either for a past season.
//
// `salaryOf(id)` / `warOf(id)` return a number, or null when the store has no
// figure (a minor leaguer has no listed salary). A null leaves that player out
// of the sum and counts him in `unknown`, so the card can say the figure is
// partial instead of reading a missing salary as $0. A minor leaguer
// (`isMlb: false`) is the exception: he has no MLB salary or WAR to find, so
// his zero is real and he is not counted as unknown.
export function sideImpact(side, { salaryOf, warOf }) {
  const players = (list) => list ?? []
  const total = (pick) => {
    let sum = 0
    let unknown = 0
    for (const p of players(side.receives)) {
      const v = pick(p.playerId)
      if (v != null) sum += v
      else if (p.isMlb !== false) unknown += 1
    }
    for (const p of players(side.sends)) {
      const v = pick(p.playerId)
      if (v != null) sum -= v
      else if (p.isMlb !== false) unknown += 1
    }
    return { sum, unknown }
  }
  const pay = total(salaryOf)
  const war = total(warOf)
  return {
    payrollUsd: pay.sum,
    payrollUnknown: pay.unknown,
    war: Math.round(war.sum * 10) / 10,
    warUnknown: war.unknown,
  }
}
