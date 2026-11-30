import { Stack } from '../ui/layout/Stack.jsx'
import { LOCKOUT, lockoutView } from './lockout.js'

// MLB.com's own photo for the 2021 lockout story (a ball on an empty mound),
// off MLB's image CDN in the deck's 5x2 cut, like the spring countdown's photo.
const PHOTO = 'https://img.mlbstatic.com/mlb-images/image/private/t_5x2/t_w1080/mlb/viid7w3ztnqmjpjoihzm.jpg'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const longDate = (iso) => `${FULL_MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`
const shortDate = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`

// The labor slide that leads the home page's story deck (wireframe 2026-11-30): the CBA,
// the days to Opening Day, and a bar against the 2021-22 lockout.
export function LockoutCard({ winter }) {
  const view = lockoutView(winter.today, winter.openingDay)
  if (!view) return null
  const { headline, toOpening, bar, status } = view

  return (
    <article className="deck-sign lockout" aria-label="Labor watch">
      <div className="deck-sign__photo">
        <img src={PHOTO} alt="" loading="lazy" decoding="async" />
        <div className="deck-sign__cap">
          <h2 className="deck-sign__head">
            {headline.mark ? `${headline.lead} ${headline.mark}` : headline.lead}
          </h2>
        </div>
      </div>
      <Stack gap="snug" className="deck-sign__deal">
      {toOpening != null && (
        <p className="lockout__od">
          <span>Opening Day is</span> {longDate(winter.openingDay)} | {toOpening} {toOpening === 1 ? 'day' : 'days'} away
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
              <em>2021–22 lockout: {LOCKOUT.lastLockoutDays} days</em>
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
    </article>
  )
}
