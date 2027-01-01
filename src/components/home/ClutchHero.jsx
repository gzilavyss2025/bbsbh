import { useState } from 'react'
import { monthDayName } from '../../lib/dates.js'
import { useRouteLink } from '../../lib/nav.js'
import { gamePath } from '../../lib/route.js'
import { teamAbbr, teamClubName } from '../../lib/teams.js'
import { Headshot } from '../player/Headshot.jsx'
import { Door } from '../ui/control/Door.jsx'
import { Cluster } from '../ui/layout/Cluster.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { Band } from './Band.jsx'
import { COPY } from './copy.js'
import { turnStory } from './turnStory.js'

// The hero: every hitter of the season who came up with the bases loaded, two outs and the home
// club down one, 9th inning or later. A card is a button; the one picked tells its story below.
// It opens on the last of the year.
export function ClutchHero({ data }) {
  const linkProps = useRouteLink()
  const [at, setAt] = useState(data.turns.length - 1)
  const t = data.turns[at]
  const words = COPY.hero
  // Gameday keeps extra innings locked until the 9th is played (ADR-0008), so those open there.
  const game = gamePath(t.date, teamAbbr({ id: t.away }), teamAbbr({ id: t.home }), `bottom${Math.min(t.inning, 9)}`, t.game)
  return (
    <Band tone="tint">
      <Stack gap="loose" className="hl__stack">
        <h1 className="hl-hero__title">{words.title}</h1>
        <p className="hl__prose">{words.body}</p>
        <ul className="hl-clutch">
          {data.turns.map((p, i) => (
            <li key={`${p.date}:${p.id}`}>
              <button
                type="button"
                className={`hl-clutch__card${p.result === 'hit' ? ' is-hit' : ''}`}
                aria-pressed={i === at}
                onClick={() => setAt(i)}
              >
                <Headshot personId={p.id} name={p.name} teamId={p.home} className="hl-clutch__shot" />
                <span className="hl-clutch__name">{p.name}</span>
                <span className="hl-clutch__mark">{words.results[p.result]}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="hl-clutch__story" aria-live="polite">
          <p className="hl-clutch__date">{monthDayName(t.date)}, {teamClubName(t.away)} at {teamClubName(t.home)}</p>
          <p className="hl__prose">{turnStory(t, teamClubName)}</p>
        </div>
        <Cluster gap="base">
          <Door className="hl__door" {...linkProps('/pressure-moments')}>{words.link}</Door>
          <Door className="hl__door" {...linkProps(game)}>{t.inning > 9 ? words.extras : words.game}</Door>
        </Cluster>
      </Stack>
    </Band>
  )
}
