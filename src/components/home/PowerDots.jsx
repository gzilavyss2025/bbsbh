import { teamClubName } from '../../lib/teams.js'
import { Card } from '../ui/frame/Card.jsx'
import { COPY } from './copy.js'

const LAST = 30

// Every champion since 2000 by its rank in home run rate, 1st at the top.
export function PowerDots({ ranks }) {
  const [first] = ranks[0]
  const span = ranks.at(-1)[0] - first
  const x = (year) => `${((year - first) / span) * 100}%`
  const bottom = ranks.filter(([, , rank]) => rank === LAST)
  const named = bottom.map(([year, club]) => `${year} ${teamClubName(club)}`)
  return (
    <Card as="div" frame="stamped" className="hl-power">
      <p className="hl-power__note">{COPY.power.top}</p>
      <div className="hl-power__plot" role="img" aria-label={`Home run rate rank of each champion since ${first}. Ranked last: ${named.join(' and ')}.`}>
        {ranks.map(([year, club, rank]) => (
          <span
            key={year}
            title={`${year} ${teamClubName(club)}: ${rank}`}
            className={rank === LAST ? 'hl-power__dot hl-power__dot--last' : 'hl-power__dot'}
            style={{ '--x': x(year), '--y': `${((rank - 1) / (LAST - 1)) * 100}%` }}
          />
        ))}
      </div>
      <div className="hl-power__years">
        {bottom.map(([year, club]) => (
          <span key={year} style={{ '--x': x(year) }} className={year === ranks.at(-1)[0] ? 'is-end' : undefined}>
            {year} {teamClubName(club)}
          </span>
        ))}
      </div>
      <p className="hl-power__note">{COPY.power.bottom}</p>
    </Card>
  )
}
