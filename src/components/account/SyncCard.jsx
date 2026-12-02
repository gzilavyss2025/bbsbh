import { useEffect, useId, useRef, useSyncExternalStore } from 'react'
import { SignIn } from '@clerk/clerk-react'
import { SYNCED_ITEMS } from '../../lib/account/syncClaims.js'
import { Button } from '../ui/control/Button.jsx'
import { Cluster } from '../ui/layout/Cluster.jsx'
import { Grid } from '../ui/layout/Grid.jsx'
import { Stack } from '../ui/layout/Stack.jsx'

// THE INLINE SYNC CARD (Direction A, build path (a)). Clerk's own <SignIn/>,
// mounted in place inside a Tally card instead of Clerk's modal. Every sign-in
// door (the header's "Sync", the Game Log pitch, the slate's third-game pitch)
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
// One card is open at a time, page-wide: the store holds the id of the door
// that opened it, and only that door's hook returns the card to render.
let openId = null
const listeners = new Set()
const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function setOpenId(id) {
  openId = id
  listeners.forEach((fn) => fn())
}

// `onNotNow` is the host's own one-shot dismissal (usePromptDismiss, so the
// prompt it sits in stays gone). Every way to close the card runs it: the
// "Not now" button and a second tap on the door. Closing returns focus to the
// door.
export function useSyncCard(onNotNow) {
  const id = useId()
  const door = useRef(null)
  const open = useSyncExternalStore(subscribe, () => openId === id)
  useEffect(() => () => {
    if (openId === id) setOpenId(null)
  }, [id])
  const close = () => {
    onNotNow?.()
    setOpenId(null)
    door.current?.focus()
  }
  return {
    open,
    doorProps: {
      ref: door,
      'aria-expanded': open,
      onClick: open ? close : () => setOpenId(id),
    },
    card: open ? <SyncCard onNotNow={close} /> : null,
  }
}

function SyncCard({ onNotNow }) {
  const form = useRef(null)
  const title = useId()
  // Clerk draws its form after this card mounts: focus the first field the
  // moment it exists.
  useEffect(() => {
    const el = form.current
    const focusFirst = () => {
      const field = el.querySelector('input:not([type="hidden"])')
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
  return (
    <Grid as="section" min="18rem" gap="loose" className="synccard" aria-labelledby={title}>
      <Stack gap="snug">
        <h2 id={title} className="synccard__title">
          Pick these up on any screen
        </h2>
        <Cluster as="ul" gap="base" rowGap="tight" className="synccard__claims">
          {SYNCED_ITEMS.map((claim) => (
            <li key={claim.id}>{claim.label}</li>
          ))}
        </Cluster>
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
