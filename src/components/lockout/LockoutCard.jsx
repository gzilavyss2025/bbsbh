import { Stack } from '../ui/layout/Stack.jsx'
import { LOCKOUT, lockoutView } from './lockout.js'

// MLB.com's own photo for the 2021 lockout story (a ball on an empty mound),
// off MLB's image CDN in the deck's 5x2 cut, like the spring countdown's photo.
const PHOTO = 'https://img.mlbstatic.com/mlb-images/image/private/t_5x2/t_w1080/mlb/viid7w3ztnqmjpjoihzm.jpg'
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const longDate = (iso) => `${FULL_MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`

// The labor slide that leads the home page's story deck (wireframe 2026-11-30): the CBA,
// the days to Opening Day, and the 2021-22 lockout for scale.
export function LockoutCard({ winter }) {
  const view = lockoutView(winter.today, winter.openingDay)
  if (!view) return null
  const { headline, toOpening, lockedOutDays, status } = view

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
      {/* Option A (Gary, 2026-11-30): three scorebook figures, the Skubal slide's deal line. */}
      <dl className="deck-sign__terms lockout__terms">
        {toOpening != null && (
          <div className="lockout__hot"><dt>days to Opening Day</dt><dd>{toOpening}</dd></div>
        )}
        <div><dt>days locked out</dt><dd>{lockedOutDays}</dd></div>
        <div><dt>days, 2021–22 lockout</dt><dd>{LOCKOUT.lastLockoutDays}</dd></div>
      </dl>
      {toOpening != null && (
        <p className="deck-sign__note">
          Opening Day is {longDate(winter.openingDay)}. The last lockout ended {longDate(LOCKOUT.lastLockoutEnded)}, {LOCKOUT.lastLockoutEnded.slice(0, 4)}, and that season opened a week late.
        </p>
      )}
      {status && <p className="deck-sign__note"><strong>Status</strong> {status}</p>}
      </Stack>
    </article>
  )
}
