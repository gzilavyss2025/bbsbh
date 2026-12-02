import '../../styles/account/sync-card.css'
import { useEffect, useId, useRef, useState } from 'react'
import { SignIn } from '@clerk/clerk-react'
import { useStamps } from '../../hooks/useStamps.js'
import { countGamesInProgress } from '../../lib/account/localData.js'
import { browserStorage } from '../../lib/account/preferencesStorage.js'
import { SYNCED_ITEMS, holdsLine } from '../../lib/account/syncClaims.js'
import { Button } from '../ui/control/Button.jsx'
import { Grid } from '../ui/layout/Grid.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { useSyncCardState } from './syncCardState.js'

// THE INLINE SYNC CARD (Direction A, build path (a)). Clerk's own <SignIn/>,
// mounted in place inside a Tally card instead of Clerk's modal. Every sign-in
// door (the header's "Sync", the Game Log pitch, the slate's third-game pitch,
// My Tally's panel)
// opens THIS card where the door is; none of them overlays the page. Reached
// only from Clerk-gated, lazily imported modules (AccountButton,
// LogbookAccountGate, ContinueScoring), so @clerk/clerk-react stays out of the
// entry chunk.
//
// Which methods show (Google, email code) is a Clerk Dashboard setting, not a
// prop. `routing="virtual"` is what Clerk's own modal runs, so the OAuth round
// trip behaves as it did. `withSignUp` lets one flow create the account.
// Everything Clerk draws is dressed by the ONE object in lib/clerkAppearance.js.
//
// The door's state (one card open at a time, collapse vs "Not now") lives in
// syncCardState.js. `onNotNow` is the host's own one-shot dismissal
// (usePromptDismiss, so the prompt it sits in stays gone). Only the "Not now"
// button runs it. A second tap on the door only collapses the card and returns
// focus to the door. Opening another door swaps the card without either.
export function useSyncCard(onNotNow) {
  const { open, notNow, doorProps } = useSyncCardState(onNotNow)
  return { open, doorProps, card: open ? <SyncCard onNotNow={notNow} /> : null }
}

function SyncCard({ onNotNow }) {
  const card = useRef(null)
  const form = useRef(null)
  const title = useId()
  // The headline names what this device holds (counts only, read once at open).
  const { all } = useStamps()
  const [games] = useState(() => countGamesInProgress(browserStorage()))
  const holds = holdsLine({ games, stamps: all.length })
  // Bring the card on screen (a header door opens it at the top of a page that
  // may be scrolled; scroll-margin-top in styles/account/sync-card.css clears the sticky bar),
  // then focus its first field as soon as Clerk has drawn one. A Google-only
  // form has no text field: its first button takes focus instead.
  useEffect(() => {
    card.current.scrollIntoView({ block: 'nearest' })
    const el = form.current
    const focusFirst = () => {
      const field = el.querySelector('input:not([type="hidden"])') ?? el.querySelector('button')
      field?.focus()
      return Boolean(field)
    }
    if (focusFirst()) return undefined
    const watch = new MutationObserver(() => focusFirst() && watch.disconnect())
    watch.observe(el, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [])
  // Back to the page the card opened on, so Google's round trip lands you where
  // you were.
  const here = window.location.href
  const [wide] = useState(() => window.matchMedia?.('(min-width: 740px)').matches === true)
  return (
    <Grid ref={card} as="section" min="18rem" gap="loose" className="synccard" aria-labelledby={title}>
      <Stack gap="snug">
        <h2 id={title} className="synccard__title">
          {holds ? 'Take these to your other devices' : 'Keep your scorebook in step across devices'}
        </h2>
        {holds && <p className="synccard__holds">{holds} on this device.</p>}
        {/* What syncs: open beside the form at the wide step (740px), folded on a
            phone so the form is not pushed below five lines of claims. */}
        <details className="synccard__what" open={wide}>
          <summary className="synccard__whatlabel">What syncs</summary>
          <Stack as="ul" gap="tight" className="synccard__claims">
            {SYNCED_ITEMS.map((claim) => (
              <li key={claim.id}>{claim.label}</li>
            ))}
          </Stack>
        </details>
      </Stack>
      <Stack gap="snug">
        <div ref={form}>
          <SignIn routing="virtual" withSignUp forceRedirectUrl={here} signUpForceRedirectUrl={here} />
        </div>
        <Button skin="ghost" className="synccard__notnow" onClick={onNotNow}>
          Not now
        </Button>
      </Stack>
    </Grid>
  )
}
