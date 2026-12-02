import { useUser } from '@clerk/clerk-react'
import { SiteHeader } from '../chrome/SiteHeader.jsx'
import { ReportFooter } from '../chrome/ReportFooter.jsx'
import { Loader } from '../ui/Loader.jsx'
import { LogbookLanding } from './LogbookLanding.jsx'
import { useSyncCard } from './SyncCard.jsx'

// Both landing buttons open the same inline card under the actions (Clerk's
// <SignIn withSignUp/> makes the account on first sign-in, so there is one flow).
// The landing has no one-shot prompt of its own to dismiss: its device note
// keeps its own ✕, so "Not now" only closes the card.
function SyncAction({ className, children }) {
  const { doorProps, card } = useSyncCard()
  return (
    <>
      <button type="button" className={className} {...doorProps}>
        {children}
      </button>
      {card}
    </>
  )
}

// This component is reached only through LogbookPage's Clerk-configured
// dynamic import. Waiting for Clerk is distinct from an empty book: rendering
// the collection before auth resolves would briefly expose local contents and
// then replace them with the signed-out pitch.
export function LogbookAccountGate({ Book, pageProps }) {
  const { isLoaded, isSignedIn } = useUser()

  if (!isLoaded) {
    return (
      <div className="screen logbook">
        <SiteHeader />
        <Loader />
        <ReportFooter />
      </div>
    )
  }

  if (isSignedIn) return <Book {...pageProps} />

  return <LogbookLanding SignUpAction={SyncAction} SignInAction={SyncAction} />
}
