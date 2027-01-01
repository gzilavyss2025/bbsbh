import { useRouteLink } from '../../lib/nav.js'
import { Door } from '../ui/control/Door.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { Band } from './Band.jsx'
import { COPY } from './copy.js'

// The season's biggest comeback as the winner's chance to win, play by play.
export function RideChart({ ride }) {
  const linkProps = useRouteLink()
  const { line, innings, low } = ride
  const end = line.length - 1
  const x = (i) => (i / end) * 100
  const points = line.map((v, i) => `${x(i).toFixed(2)},${(100 - v).toFixed(1)}`).join(' ')
  const words = COPY.ride
  return (
    <Band tone="ink">
      <Stack gap="loose" className="hl__stack hl__stack--wide">
        <div className="hl__split hl__split--low">
          <h2 className="hl__title">{words.title}</h2>
          <Stack gap="base">
            <p className="hl__prose">{words.body}</p>
            <Door className="hl__door" {...linkProps('/wild-rides')}>{words.link}</Door>
          </Stack>
        </div>
        <figure className="hl-ride">
          <figcaption className="hl-ride__head">{words.chart}</figcaption>
          <div className="hl-ride__plot">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={words.alt}>
              <line className="hl-ride__half" x1="0" y1="50" x2="100" y2="50" />
              <polyline className="hl-ride__line" points={points} />
            </svg>
            <span className="hl-ride__tag hl-ride__tag--half">50%</span>
            <span className="hl-ride__tag hl-ride__tag--low" style={{ '--x': `${x(line.indexOf(low))}%` }}>{low}%</span>
            <span className="hl-ride__tag hl-ride__tag--end">{words.tag}</span>
          </div>
          <div aria-hidden="true" className="hl-ride__innings">
            {innings.map((n, i) => <span key={i} style={{ flexGrow: n }}>{i + 1}</span>)}
          </div>
        </figure>
      </Stack>
    </Band>
  )
}
