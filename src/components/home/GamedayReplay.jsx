import { useState } from 'react'
import { useFavoriteTeam } from '../../hooks/preferences/useFavoriteTeam.js'
import { monthDayName } from '../../lib/dates.js'
import { useRouteLink } from '../../lib/nav.js'
import { gamePath } from '../../lib/route.js'
import { teamAbbr, teamClubName } from '../../lib/teams.js'
import { Button } from '../ui/control/Button.jsx'
import { Door } from '../ui/control/Door.jsx'
import { Cluster } from '../ui/layout/Cluster.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { Band } from './Band.jsx'
import { COPY } from './copy.js'

const PATH = '/07192026/miamil/bottom9'

// Gameday, shown rather than described: two real screens of one at-bat, and a door into it. A
// reader with a club gets one of its own games too, opened at the first inning with no result told.
export function GamedayReplay({ clubGames }) {
  const linkProps = useRouteLink()
  const { favoriteTeamId, hasClubOpinion } = useFavoriteTeam()
  const [step, setStep] = useState(0)
  const own = hasClubOpinion ? clubGames[favoriteTeamId] : null
  const words = COPY.gameday
  return (
    <Band tone="ink" id="gameday">
      <div className="hl__split hl__split--device">
        <Stack gap="loose" className="hl__stack">
          <h2 className="hl__title">{words.title}</h2>
          {words.body.map((t) => <p key={t} className="hl__prose">{t}</p>)}
          <Cluster gap="base">
            <Button className="hl-gd__next" onClick={() => setStep(1 - step)}>{step ? words.back : words.next}</Button>
            <Button href={PATH} {...linkProps(PATH)}>{words.open}</Button>
          </Cluster>
          {own && (
            <Door className="hl__door" {...linkProps(gamePath(own[0], teamAbbr({ id: own[1] }), teamAbbr({ id: own[2] }), 'top1'))}>
              {words.own(teamClubName(favoriteTeamId), monthDayName(own[0]), teamClubName(own[1]), teamClubName(own[2]))}
            </Door>
          )}
        </Stack>
        <div className="hl-gd" aria-live="polite">
          {/* Both screens stay mounted, so the second is loaded before it is asked for. */}
          {words.alt.map((alt, i) => (
            <img key={alt} src={`/home/gameday-${i + 1}.webp`} alt={alt} width="780" height="1524" loading="lazy" decoding="async" hidden={i !== step} />
          ))}
        </div>
      </div>
    </Band>
  )
}
