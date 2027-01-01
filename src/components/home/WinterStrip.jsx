import { useState } from 'react'
import { daysBetween } from '../../lib/time/seasonPhase.js'
import { useRouteLink } from '../../lib/nav.js'
import { GameFinderModal } from '../game/GameFinderModal.jsx'
import { lockoutView } from '../lockout/lockout.js'
import { Door } from '../ui/control/Door.jsx'
import { Cluster } from '../ui/layout/Cluster.jsx'
import { Band } from './Band.jsx'
import { COPY } from './copy.js'

// Where the winter stands, off MLB's own season dates, and the three doors a fan wants in it.
export function WinterStrip({ today, winter, games }) {
  const linkProps = useRouteLink()
  const [finding, setFinding] = useState(false)
  // A dash holds the figure's place until the dates are in.
  const days = (date) => {
    const n = winter ? daysBetween(today, date) : null
    return winter ? n > 0 && `${n} ${n === 1 ? 'day' : 'days'}` : '–'
  }
  const lockedOut = lockoutView(today, winter?.openingDay)?.lockedOutDays
  const facts = [
    [days(winter?.openingDay), COPY.winter.opener],
    [days(winter?.springStartDate), COPY.winter.spring],
    [lockedOut > 0 ? `Day ${lockedOut}` : null, COPY.winter.lockout],
  ].filter(([v]) => v)
  return (
    <Band tone="card" className="hl-winter">
      <dl className="hl-winter__facts">
        {facts.map(([value, label]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Cluster gap="base">
        <Door className="hl__door" {...linkProps(games)}>{COPY.winter.calendar}</Door>
        <Door className="hl__door" {...linkProps('/free-agents')}>{COPY.winter.agents}</Door>
        <Door className="hl__door" onClick={() => setFinding(true)}>{COPY.winter.past}</Door>
      </Cluster>
      {finding && <GameFinderModal onClose={() => setFinding(false)} />}
    </Band>
  )
}
