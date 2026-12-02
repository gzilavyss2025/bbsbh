# src/components/transactions — roster-move surfaces

## The wire: two presentations, never both at once

The home slate's rolling three-day league feed (issue #772,
`api/transactions/leagueFeed.js`) has **two presentations split by width, and never both
at once** — and **neither stands in the slate's flow**, which is the whole shape of the
split. `GameSelect` picks at `WIDE_QUERY`.

- **Wide:** `WireRail` runs down the right of the games — one column, no scroller of its
  own, so the wheel always belongs to the slate (ADR-0062).
- **Phone:** there is no sideways room, so `WireDock` is a bottom-anchored sheet with three
  detents (rail / half / full) that puts the wire under a thumb (ADR-0061).
- Either way the games keep the fold: the in-flow card these replaced ran 658px of a 900px
  window and pushed every game card below it.
- **`MoveRow` draws a move for both**, so the two can't drift. Both draw the full row
  (`MoveItems … marks`); `MoveRow`'s `compact` variant has no caller now.
- **The rail fits itself to the games column** and puts the rest behind one control, so the
  wire fills the page and never lengthens it. A three-day window runs 41-65 stories against
  a games column of ~1,900px.
- The sheet itself is `ui/dock/SheetDock.jsx` (shared with `bracket/BracketDock`).
  `ui/dock/dockPhysics.js` is the drag's arithmetic, pure and unit-tested
  (`test/dock-physics.test.js`), because a sheet's feel is otherwise only assessable by
  flicking a phone.
- Neither reuses the club page's rows. A club's page sits under its own name, so
  `stripLeadingClub` takes the club out of every cutline; on a league-wide feed half the
  cards would read "Sent LHP Kent Emanuel outright to Louisville Bats" with no subject at
  all. Naming the club is the sentence's missing half here, which is why each row leads
  with a colour spine, a mark and an abbreviation.
- Both are a ledger rather than a deck because a real 48 hours holds ~35 stories and the
  worst of a measured month held 125 — the wrong shape for a swipe on the busiest page in
  the app.
- Two things only a browser can see, and both have specs: the rail's layout — that the
  games start level with it, that its fit ends on a whole row at the games' foot, and that
  the shell widens only for a rail that exists (`e2e/wire-rail.spec.js`) — and the dock's
  floor, where the slate pads its bottom by the rail's MEASURED height so the Reveal all
  results bar, a seal control, can never end up under it (`e2e/wire-dock.spec.js`).

## The club surfaces reuse the primitives, never the layout

`MoveRow` is where the tone maps, the dateline and the cutline renderer live for every
surface, wire and club alike. **The home page's ledger card is the standard** (Gary, 2026-12-02): `LedgerCard.jsx` is its
shell (optional club strip, the list, a footer-bar door). The home ledger (`OffseasonLead.jsx`)
and the club ledger page (`screens/team/TeamTransactionsPage.jsx`) both draw it; each keeps its
own paging (date windows vs the club's cursor). The club page draws no strip and trims the
club from its rows (`MoveItems`' `teamId`). The wire's club chip goes to that page.

## The wire standard lives in `MoveItems`

Every surface that draws moves goes through `MoveItems`, so the treatment can't drift:
a major move (`api/transactions/major.js`) is a full card and the rest one line each,
every row carries its player notes (`WireFacts.jsx`, written by
`api/transactions/templates.js`), and a move that answers an earlier one shows its
reply quote (`ReplyQuote.jsx`, rules in `api/transactions/replies.js`). A club ledger
passes `teamId`, since its stories carry no club. The player page's moves module is
the one surface that draws its own.
