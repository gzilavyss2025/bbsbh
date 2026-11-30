import { Card } from '../ui/frame/Card.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { LOCKOUT, lockoutView } from './lockout.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shortDate = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`

// The labor card that leads MLB's winter page (wireframe 2026-11-30): the CBA,
// the days to Opening Day, and a bar against the 2021-22 lockout.
export function LockoutCard({ winter }) {
  const view = lockoutView(winter.today, winter.openingDay)
  if (!view) return null
  const { headline, toOpening, bar, status } = view

  return (
    <Card as="aside" frame="stamped" className="lockout" aria-label="Labor watch">
      <Stack gap="snug">
      <p className="lockout__eyebrow">Labor watch</p>
      <p className="lockout__big">
        {headline.lead} <b>{headline.mark}</b>
      </p>
      {toOpening != null && (
        <p className="lockout__od">
          <span>Opening Day</span> {shortDate(winter.openingDay)} · {toOpening} {toOpening === 1 ? 'day' : 'days'}
        </p>
      )}
      {bar && (
        <div className="lockout__barwrap">
          <div
            className="lockout__bar"
            role="img"
            aria-label={`Day ${bar.day} of ${bar.span} to Opening Day. The 2021–22 lockout lasted ${LOCKOUT.lastLockoutDays} days.`}
          >
            <i style={{ width: `${bar.fill * 100}%` }} />
            <span className="lockout__tick" style={{ left: `${bar.tick * 100}%` }}>
              <em>2021–22: {LOCKOUT.lastLockoutDays} days</em>
            </span>
          </div>
          <div className="lockout__ends">
            <span>{shortDate(LOCKOUT.cbaExpires)}</span>
            <span>Opening Day</span>
          </div>
        </div>
      )}
      {status && <p className="lockout__status"><span>Status</span> {status}</p>}
      </Stack>
    </Card>
  )
}
