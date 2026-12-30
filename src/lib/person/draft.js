// THE DRAFT HE SIGNED OUT OF — one rule for the trade card
// (lib/trade/pedigree.js), the player page (api/person/identity.js) and the
// wire's stories (api/transactions/playerFacts.js). Pure.
//
// statsapi's `drafts[]` holds every pick of a player, and two kinds of row are
// not how he turned pro: a Rule 5 pick, and a pick he turned down. `draftYear`
// is the last year he was up for the amateur draft, picked or not. Checked
// 2026-12-30 on the 3,486 players with a pick in the 30 organizations.

// RV, RA and RT are the Rule 5 draft's phases (/api/v1/draftTypes). The amateur
// codes are JR and, before 1987, the January, secondary and Legion drafts.
const isAmateur = (d) => !/^R/.test(d.draftType?.code ?? '')

// Every signing on file, oldest first: SGN is a drafted player's signing
// (or a re-signing), SFA and IFA a free agent's.
export function signingsOf(transactions) {
  return (transactions ?? [])
    .filter((t) => ['SGN', 'SFA', 'IFA'].includes(t.typeCode) && t.date)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

// The feed's own `drafts[]` row, or null for a player who signed undrafted.
export function signedDraft(person, transactions = person?.transactions) {
  const picks = (person?.drafts ?? []).filter(isAmateur).sort((a, b) => Number(b.year) - Number(a.year))
  const year = Number(person?.draftYear)
  if (!picks.length || !year) return picks[0] ?? null
  const signings = signingsOf(transactions)
  const own =
    picks.find((d) => Number(d.year) === year) ??
    // `draftYear` can be wrong (Colby Halter): his club signed him that year.
    picks.find((d) => signings.some((t) => t.typeCode === 'SGN' && t.toTeam?.id === d.team?.id && t.date.startsWith(String(d.year))))
  if (own) return own
  // A veteran's feed can lack his first contract (Jonny Venters). Then nothing
  // shows he turned the pick down, so it stands.
  const first = signings[0]?.date
  const firstIsMissing = transactions && (!first || (person.mlbDebutDate && first > person.mlbDebutDate))
  return firstIsMissing ? picks[0] : null
}
