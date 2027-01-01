import { useState } from 'react'
import { useFavoriteTeam } from '../../hooks/preferences/useFavoriteTeam.js'
import { teamAbbr, teamClubName } from '../../lib/teams.js'
import { Button } from '../ui/control/Button.jsx'
import { Card } from '../ui/frame/Card.jsx'
import { Grid } from '../ui/layout/Grid.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { Finding } from './Band.jsx'
import { COPY } from './copy.js'

// Games played after elimination: the fewest, the most, and the club you pick between them.
export function LostSeptembers({ data }) {
  const { favoriteTeamId, hasClubOpinion } = useFavoriteTeam()
  const ranked = Object.entries(data.clubs).map(([id, n]) => ({ id: Number(id), n })).sort((a, b) => a.n - b.n)
  const fewest = ranked[0]
  const most = ranked.at(-1)
  const ends = [fewest.id, most.id]
  const mine = hasClubOpinion && !ends.includes(favoriteTeamId) ? favoriteTeamId : null
  const [picked, setPicked] = useState(mine)
  const extra = ranked.find((c) => c.id === picked && !ends.includes(c.id))
  const row = ({ id, n }, tone) => (
    <div key={tone} className="hl-lost__row">
      <span className="hl-lost__club">{teamClubName(id)}</span>
      <span className="hl-lost__n">{n}</span>
      <span aria-hidden="true" className={`hl-lost__bar hl-lost__bar--${tone}`} style={{ '--w': `${(n / most.n) * 100}%` }} />
    </div>
  )
  const clubs = ranked
    .map(({ id }) => ({ id, abbr: teamAbbr({ id }) }))
    .sort((a, b) => a.abbr.localeCompare(b.abbr))
  return (
    <Finding words={COPY.lost} path="/eliminated">
      <Card as="div" frame="stamped">
        <Stack gap="loose">
          <div aria-live="polite">
            <Stack gap="loose">
              {row(fewest, 'good')}
              {row(most, 'bad')}
              {extra && row(extra, 'mine')}
            </Stack>
          </div>
          <h3 className="hl__group">{COPY.lost.pick}</h3>
          <Grid min="3.25rem" gap="snug" role="group" aria-label="Pick a club">
            {clubs.map(({ id, abbr }) => (
              <Button
                key={id}
                className="hl-lost__pick"
                aria-label={teamClubName(id)}
                pressed={id === picked || ends.includes(id)}
                disabled={ends.includes(id)}
                onClick={() => setPicked(id === picked ? null : id)}
              >
                {abbr}
              </Button>
            ))}
          </Grid>
        </Stack>
      </Card>
    </Finding>
  )
}
