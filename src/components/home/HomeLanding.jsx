import '../../styles/home/landing.css'
import '../../styles/home/findings.css'
import findings from '../../lib/data/home-findings.json'
import { PAGE_GROUPS } from '../../lib/reportPages.js'
import { useRouteLink } from '../../lib/nav.js'
import { slatePath } from '../../lib/route.js'
import { FEATURED_CHAINS, FEATURED_NAMES, teammatesPath } from '../../lib/teammates/featured.js'
import { scoutPath } from '../../lib/scout/path.js'
import { SiteHeader } from '../chrome/SiteHeader.jsx'
import { SiteFooter } from '../chrome/SiteFooter.jsx'
import { Door } from '../ui/control/Door.jsx'
import { Card } from '../ui/frame/Card.jsx'
import { Grid } from '../ui/layout/Grid.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { ClutchHero } from './ClutchHero.jsx'
import { WinterStrip } from './WinterStrip.jsx'
import { LostSeptembers } from './LostSeptembers.jsx'
import { RideChart } from './RideChart.jsx'
import { TownBars } from './TownBars.jsx'
import { PowerDots } from './PowerDots.jsx'
import { GamedayReplay } from './GamedayReplay.jsx'
import { Band, Finding } from './Band.jsx'
import { COPY } from './copy.js'

const GROUPS = PAGE_GROUPS.filter((g) => g.id !== 'yours')
// Cy Young to Paul Skenes, the pair the words name.
const MATES = [FEATURED_CHAINS[2][0], FEATURED_CHAINS[2].at(-1)].map((id) => ({ id, name: FEATURED_NAMES[id] }))
const REPORTS = GROUPS.reduce((n, g) => n + g.pages.length, 0)

// The brand bar, with the page's own links. Reports and Gameday jump down the page and leave the
// address (and the router) alone.
function Bar({ games }) {
  const linkProps = useRouteLink()
  const jump = (id) => ({
    href: `#${id}`,
    onClick: (e) => {
      e.preventDefault()
      document.getElementById(id)?.scrollIntoView()
    },
  })
  return (
    <div className="hl__bar">
      <SiteHeader>
        <nav className="hl__nav" aria-label="Home page">
          <a {...linkProps(games)}>Games</a>
          <a {...jump('reports')}>Reports</a>
          <a {...jump('gameday')}>Gameday</a>
        </nav>
      </SiteHeader>
    </div>
  )
}

// THE OFFSEASON HOME PAGE (ADR-0135): bare '/' in the MLB winter. One finding per section, each a
// door onto the report it came from. An open page, not a scoring surface (ADR-0034): no SealBox.
// The slate with its level ladder is one tap away, at today's dated address ("Games").
export function HomeLanding({ winter, onShowLogos }) {
  const linkProps = useRouteLink()
  const games = slatePath(winter.today)
  const { stretch, rings, longShots, scout } = findings
  const cards = [
    { ...COPY.cards.stretch, figure: stretch.figure, path: stretch.path },
    { ...COPY.cards.rings, figure: `${rings.rings} of ${rings.of}`, path: '/run-differential' },
  ]
  const scoutPair = scoutPath(scout)

  const asks = [
    { ...COPY.ask.scout, path: scoutPair },
    { ...COPY.ask.mates, path: teammatesPath(...MATES) },
    { ...COPY.ask.streaks, path: '/streaks' },
    { ...COPY.ask.log, path: '/research' },
  ]

  return (
    <div className="hl">
      <Bar games={games} />
      <main>
        <ClutchHero data={longShots} />
        <WinterStrip winter={winter} games={games} />
        <LostSeptembers data={findings.elimination} />
        <RideChart ride={findings.ride} />
        <Finding tone="marker" words={COPY.town} path="/from">
          <TownBars data={findings.birthplace} />
        </Finding>
        <Finding words={COPY.power} path="/nine-keys">
          <PowerDots ranks={findings.power} />
        </Finding>
        <Band className="hl__band--cards">
          <Grid min="17rem" gap="loose" fit>
            {cards.map((c) => (
              <Card key={c.title} as="article" frame="stamped" className="hl__card">
                <Stack gap="snug">
                  <p className="hl__figure">{c.figure}</p>
                  <h2 className="hl__cardtitle">{c.title}</h2>
                  <p className="hl__prose">{c.body}</p>
                  <Door className="hl__door" {...linkProps(c.path)}>{c.link}</Door>
                </Stack>
              </Card>
            ))}
          </Grid>
        </Band>
        <Band tone="wash">
          <div className="hl__split">
            <h2 className="hl__title">{COPY.ask.title}</h2>
            <ul className="hl__asks">
              {asks.map((r) => (
                <li key={r.title}>
                  <a className="hl__ask" {...linkProps(r.path)}>
                    <span>
                      <b className="hl__asktitle">{r.title}</b>
                      <span className="hl__prose">{r.body}</span>
                    </span>
                    <span aria-hidden="true" className="hl__asktitle">›</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </Band>
        <GamedayReplay clubGames={findings.clubGames} />
        <Band id="reports">
          <h2 className="hl__title">{COPY.reports(REPORTS)}</h2>
          <Grid min="10rem" gap="loose" fit className="hl__groups">
            {GROUPS.map((g) => (
              <nav key={g.id} aria-label={g.label}>
                <h3 className="hl__group">{g.label}</h3>
                {g.pages.map((p) => (
                  <a key={p.path} className="hl__report" {...linkProps(p.path)}>{p.label}</a>
                ))}
              </nav>
            ))}
          </Grid>
        </Band>
      </main>
      <div className="hl__foot">
        <p className="hl__credit">Teammate data from Retrosheet (www.retrosheet.org).</p>
        <SiteFooter onShowLogos={onShowLogos} />
      </div>
    </div>
  )
}

// What holds the page while the slate is still deciding that it is winter: the bar and the hero's
// ground, a screen tall, so nothing below jumps when the landing page draws.
export function HomeLandingShell({ today }) {
  return (
    <div className="hl" aria-busy="true">
      <Bar games={slatePath(today)} />
      <div className="hl__shell" />
    </div>
  )
}
