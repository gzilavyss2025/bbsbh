import '../../styles/47-trade-deadline.css'
import '../../styles/trade/stamp.css'
import { PlayerLink } from '../player/PlayerLink.jsx'
import { TeamLink } from '../team/TeamLink.jsx'
import { TeamLogo } from '../logo/TeamLogo.jsx'
import { Headshot } from '../player/Headshot.jsx'
import { ProspectStamp } from '../../screens/trade/ProspectStamp.jsx'
import { useRouteLink } from '../../lib/nav.js'
import { teamAbbr, teamFullName, teamClubName, teamChipColors } from '../../lib/teams.js'
import { Card } from '../ui/frame/Card.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { Cluster } from '../ui/layout/Cluster.jsx'
import { money } from '../../lib/trade/deal.js'

// The club's pay change for the rest of the season after the trade, and its
// full-season WAR change (lib/trade/deadlineImpact.js, built by
// gen-trade-deadline.mjs). The labels say which is which. A major leaguer with no salary on record counts at the league
// minimum and marks the pay "est."; a missing WAR is left out and counted.
// The side that gained a figure prints it in full ink, the side that gave it
// up in the caption grey, so who took on the money and the wins shows at a
// glance. No grade.
const signed = (n, fmt) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`
function ImpactStrip({ impact }) {
  if (!impact) return null
  const est = impact.payrollEstimated > 0
  const notes = []
  if (est) {
    const n = impact.payrollEstimated
    const min = impact.minSalaryUsd ? ` ${money(impact.minSalaryUsd)}` : ''
    notes.push(`Includes ${n} ${n === 1 ? 'player' : 'players'} with no salary on record, counted at the${min} minimum.`)
  }
  if (impact.warUnknown) notes.push(`${impact.warUnknown} WAR not on record.`)
  return (
    <Cluster gap="base" rowGap="tight" className="trade__impact">
      <span className={impact.payrollUsd > 0 ? 'trade__gain' : 'trade__loss'}>{`Pay rest of season ${signed(impact.payrollUsd, money)}${est ? ' est.' : ''}`}</span>
      <span className={impact.war > 0 ? 'trade__gain' : 'trade__loss'}>{`Full-season WAR ${signed(impact.war, (n) => n.toFixed(1))}`}</span>
      {notes.length > 0 && <span className="trade__impactnote">{notes.join(' ')}</span>}
    </Cluster>
  )
}

// The stats-to-date block under a traded player's name — one line for an MLB
// player (role-gated hitting/SP/RP/CL line), or a MiLB player's three lines
// (how he entered the league, games played per level, season stats). Shaped
// by scripts/gen-trade-deadline.mjs's decoratePlayerStats (fetching + the
// MLB-vs-MiLB/role decision) calling src/api/tradeDeadline.js's pure line
// formatters. Renders nothing when there's no stats data at all (e.g. a
// just-drafted player with no games and no signing record yet).
function PlayerStatLines({ stats }) {
  if (!stats) return null
  if (stats.kind === 'mlb') {
    return (
      <span className="trade__playerstats">
        <span className="trade__statperiod">Season before the trade</span>
        <span className="trade__statline">{stats.line}</span>
      </span>
    )
  }
  if (!stats.entry && !stats.levelGamesLine && !stats.line) return null
  return (
    <span className="trade__playerstats">
      {stats.entry && <span className="trade__statline trade__statline--extra">{stats.entry}</span>}
      {stats.levelGamesLine && <span className="trade__statline trade__statline--extra">{stats.levelGamesLine}</span>}
      {stats.line && <span className="trade__statperiod">Season before the trade</span>}
      {stats.line && <span className="trade__statline">{stats.line}</span>}
    </span>
  )
}

// One player landing on a team side, headshot-first per the non-sports
// "A → B transfer" UX research (Venmo/Cash App, swap UIs): avatar + name is
// the primary identity anchor, the team's own logo is already the column
// header above it. Filed under the club that ACQUIRED him (side.receives —
// see TeamSide), not the one he left, so a reader scanning one team's
// column sees who's now on the roster, not who used to be. `isMlb`
// (threaded from ctx.debutedIds in tradeDeadline.js) tells Headshot whether
// this specific player is a confirmed major leaguer — a card's teamId is
// always the MLB parent org even for a low-minors prospect swap, so
// without this every player would read as "confirmed MLB" and Headshot
// would skip straight from a missing silo photo to the team-logo fallback,
// never trying his real MiLB photo. The Top Prospect pill (rank, mostly only
// ever populated on the current season — no historical snapshots) sits above
// the name, per the deadline page's own layout ask, rather than inline after
// it like the roster list's ProspectPill usage.
function PlayerRow({ player, teamId }) {
  return (
    <li className="trade__player">
      <PlayerLink id={player.playerId} name={player.name} className="trade__playerlink">
        <Headshot
          personId={player.playerId}
          name={player.name}
          teamId={teamId}
          isMlb={player.isMlb}
          className="trade__shot theme-paper"
          onDark
        />
        <span className="trade__playerinfo">
          {(player.prospect?.rank || player.prospect?.orgRank) && (
            <ProspectStamp
              p={{ topRank: player.prospect.rank, orgRank: player.prospect.orgRank }}
              teamId={player.prospect.orgTeamId ?? teamId}
            />
          )}
          <span className="trade__nameline">
            <span className="trade__playername">{player.name}</span>
            {player.pos && <span className="trade__pos">{player.pos}</span>}
          </span>
          <PlayerStatLines stats={player.stats} />
        </span>
      </PlayerLink>
    </li>
  )
}

// The glyph shown in a consideration's photo-sized frame — decorative only,
// the label text next to it is what actually names the thing. Cash is the
// one already-in-hand asset (its own '$' + the green tone below); every
// other consideration is a still-pending promise between the two clubs, so
// they share a handshake glyph rather than each getting its own symbol.
const CONSIDERATION_ICONS = {
  cash: '$',
  ptbnl: '🤝',
  futureConsiderations: '🤝',
  intlBonus: '🤝',
  draftPick: '🤝',
}

// Cash, a player to be named later, future considerations, international
// bonus-pool space, or a draft pick — every one a real, named part of the
// trade (tradeDeadline.js's CONSIDERATION_TYPES), so each earns the same
// list-row weight as an actual player rather than a small footnote chip: a
// glyph in a photo-sized frame stands in for the missing headshot (dashed
// border marks it as "not a real photo," not a broken image), full label
// (plus a detail line, e.g. a draft pick's CBA pick number, when known)
// alongside it, same as PlayerRow. Cash alone gets a green tint — the
// app's established positive/acquired color (TeamTransactionsCard's trade
// -> --accent-positive convention) — since unlike the others it's an unambiguous,
// already-in-hand gain rather than a still-unresolved promise.
function ConsiderationRow({ consideration }) {
  const tone = consideration.type === 'cash' ? 'cash' : null
  return (
    <li className="trade__player">
      <span className="trade__playerlink trade__considerationlink">
        <span
          className={`trade__considerationicon${tone ? ` trade__considerationicon--${tone}` : ''}`}
          aria-hidden="true"
        >
          {CONSIDERATION_ICONS[consideration.type] ?? '🤝'}
        </span>
        <span className="trade__playername">{consideration.label}</span>
        {consideration.detail && <span className="trade__pos">{consideration.detail}</span>}
      </span>
    </li>
  )
}

// One team's side of the trade — its logo/name header, then everything it
// ACQUIRED (side.receives, plus every consideration it took in —
// side.considerationsIn): a reader scans one team's column to see who/what
// landed there, not who left.
function TeamSide({ side }) {
  const name = teamFullName(side.teamId) || ''
  const club = teamClubName(side.teamId) || name
  const chip = teamChipColors(side.teamId)
  const hasGot = side.receives.length > 0 || side.considerationsIn.length > 0
  const bandStyle = chip ? { background: chip.primary, color: chip.text } : undefined

  return (
    <div className="trade__side">
      <div className="trade__band" style={bandStyle}>
        <TeamLink id={side.teamId} className="trade__teamhead" ariaLabel={name}>
          <TeamLogo teamId={side.teamId} name={name} size={24} variant="mono" />
          <span className="trade__teamname">{`${club} get`}</span>
        </TeamLink>
      </div>
      <ImpactStrip impact={side.impact} />
      {hasGot && (
        <ul className="trade__players">
          {side.receives.map((p) => (
            <PlayerRow key={p.playerId} player={p} teamId={side.teamId} />
          ))}
          {side.considerationsIn.map((c) => (
            <ConsiderationRow key={c.type} consideration={c} />
          ))}
        </ul>
      )}
    </div>
  )
}

// Shape badge — almost every real trade is '2-team' (see tradeDeadline.js's
// grouping header), but a genuine 3+-team blockbuster statsapi logs as one
// combined description (e.g. the 2024-07-29 Dodgers/White Sox/Cardinals
// deal) surfaces a wider shape here.
function badgeLabel(trade) {
  return trade.shape !== '2-team' ? trade.shape : null
}

// One completed trade: a two-column "swap card" for the ordinary 2-team
// case (Team A's ACQUISITIONS on the left, Team B's on the right, a
// connector glyph between them — the pattern from Venmo/Cash App and
// swap-UI research for showing an A ↔ B exchange at a glance), or a
// stacked one-row-per-team layout for a real 3+-team blockbuster, since
// forcing extra teams into two columns reads worse than just listing each
// side in turn.
//
// The two columns stay side by side at EVERY width, phone included — the
// swap only reads as a swap while both clubs are in view at once, so on a
// phone the column pair holds and it's each player ROW that restacks
// (headshot above the name instead of beside it). Collapsing to one
// column per club, which this used to do, spends the exchange to buy
// width the rows don't need. See the @media block by .trade__swap in
// index.css.
// The clubs in the order the sentence above them names them, so the eye
// meets them left to right as it read them. A club the sentence never names
// keeps its place after the named ones.
function inSentenceOrder(trade) {
  const text = trade.cutline?.[0] ?? ''
  const at = (side) => {
    const name = teamFullName(side.teamId)
    const i = name ? text.indexOf(name) : -1
    return i < 0 ? Infinity : i
  }
  return [...trade.teams].sort((x, y) => at(x) - at(y))
}

// The trade simulator rebuilds a deal from its address (screens/trade/
// TradePage.jsx): team/with name the clubs, a=/b= place the players each one
// sends. Two-club trades only; the simulator has two sides.
function simulatorPath(trade) {
  const [a, b] = trade.teams
  const q = new URLSearchParams({
    team: teamAbbr({ id: a.teamId }),
    with: teamAbbr({ id: b.teamId }),
    a: a.sends.map((p) => p.playerId).join(','),
    b: b.sends.map((p) => p.playerId).join(','),
  })
  return `/trade-simulator?${q}`
}

export function TradeCard({ trade }) {
  const badge = badgeLabel(trade)
  const isSwap = trade.teams.length === 2
  const teams = inSentenceOrder(trade)
  // The simulator replays players only: a side that sent cash or a promise
  // alone would land on an empty side, so that trade gets no replay link.
  const replayable = isSwap && trade.teams.every((side) => side.sends.length > 0)
  const linkProps = useRouteLink()

  return (
    <Card as="article" frame="stamped" body="flush" className="trade">
      {badge && <p className="trade__badge">{badge}</p>}
      {trade.cutline.map((line, i) => (
        <p className="trade__cutline" key={i}>
          {line}
        </p>
      ))}
      {isSwap ? (
        <div className="trade__swap">
          <TeamSide side={teams[0]} />
          <TeamSide side={teams[1]} />
        </div>
      ) : (
        <Stack className="trade__stack">
          {teams.map((side) => (
            <TeamSide key={side.teamId} side={side} />
          ))}
        </Stack>
      )}
      {replayable && (
        <a className="trade__replay" {...linkProps(simulatorPath(trade))}>
          Replay in the trade simulator ›
        </a>
      )}
    </Card>
  )
}
