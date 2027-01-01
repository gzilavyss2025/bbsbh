// The Tally wordmark (SiteHeader on every in-game page, and the slate's
// own title) sends you home — but as a full-page reload rather than a client-side
// route change, so it doubles as a "refresh" from wherever you are. On the slate
// itself this simply reloads the day's games.
//
// `path` exists for the slate's own wordmark, which has to land on today's
// games in the league you are already reading rather than dropping you back to
// MLB: the league is part of the address now (ADR-0056), so "home" has to be
// built rather than assumed. Everywhere else calls it bare and gets '/'.
export function goHome(path = '/') {
  window.location.assign(path)
}

// The season the offseason home page's findings are about (lib/data/home-findings.json), and the
// day the next spring's games begin. The landing page shows only between that season's November 1
// and that day; move both when gen-home-findings.mjs is rerun.
export const HOME_SEASON = 2026
export const HOME_UNTIL = '2027-02-19'

// Is `today` (YYYY-MM-DD) in the winter the home page is about?
export const inHomeWinter = (today) => today >= `${HOME_SEASON}-11-01` && today < HOME_UNTIL
