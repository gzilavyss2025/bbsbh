import { Suspense } from 'react'
import { lazyNamed } from '../../lib/react/lazyNamed.js'
import { TallyLockup } from './TallyBrand.jsx'
import { SiteSearchButton } from './SiteSearch.jsx'
import { SiteMenuButton } from './SiteMenu.jsx'
import { LogbookButton } from './LogbookButton.jsx'
import { goHome } from '../../lib/home.js'
import { isClerkEnabled } from '../../lib/clerkConfig.js'

// AccountButton.jsx imports @clerk/clerk-react at its top, so it's only
// dynamically imported (and only then does that SDK ever reach a user's
// device) when a deploy actually configures Clerk — see main.jsx's matching
// dynamic import and clerkConfig.js.
const AccountButton = isClerkEnabled
  ? lazyNamed(() => import('../account/AccountButton.jsx'), 'AccountButton')
  : null

// The Tally wordmark shown atop every screen (except
// the slate, which is already home) — tapping it returns to '/' with a full
// reload (see lib/home.js). Not sticky; each screen still owns whatever
// page-specific header sits below it. The search + Game Log + menu buttons
// ride on the same row so site-wide search, the Game Log, and the standalone
// pages (standings, prospects, etc.) are reachable from anywhere (the slate
// gets its own copy in its topbar — see GameSelect — since it doesn't render
// SiteHeader). `children` is a page's own links, drawn between the mark and the icons (the
// offseason home page's).
export function SiteHeader({ children }) {
  return (
    <div className="sitebar">
      <button
        type="button"
        className="sitebar__home"
        onClick={() => goHome()}
        aria-label="Back to games"
      >
        <TallyLockup height={22} />
      </button>
      {children}
      <div className="sitebar__actions">
        <SiteSearchButton />
        <LogbookButton />
        <SiteMenuButton />
        {AccountButton && (
          <Suspense fallback={null}>
            <AccountButton />
          </Suspense>
        )}
      </div>
    </div>
  )
}
