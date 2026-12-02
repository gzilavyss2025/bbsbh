import { rosteredBio } from './heroData.js'
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { loadPlayerCore } from '../../../api/player/core.js'
import { loadPlayerOverview } from '../../../api/player/overview.js'
import { useAsync } from '../../../hooks/useAsync.js'
import { useDocumentTitle } from '../../../hooks/useDocumentTitle.js'
import { holdSectionInView } from '../../../hooks/scroll/holdSectionInView.js'
import { motionIsReduced } from '../../../hooks/preferences/motionIsReduced.js'
import { hasSeen, markSeen, viewKey } from '../../../lib/motion/inViewOnce.js'
import { replayClass } from '../../../lib/jumpbar/land.js'
import { LinkScope } from '../../../lib/nav.jsx'
import { AsyncGate } from '../../../components/ui/AsyncGate.jsx'
import { Loader } from '../../../components/ui/Loader.jsx'
import { Notice } from '../../../components/ui/state/Notice.jsx'
import { Button } from '../../../components/ui/control/Button.jsx'
import { Stack } from '../../../components/ui/layout/Stack.jsx'
import { SiteHeader } from '../../../components/chrome/SiteHeader.jsx'
import { BackBtn } from '../../../components/chrome/BackBtn.jsx'
import { HubTabBar } from '../../../components/chrome/HubTabBar.jsx'
import { AsOfBanner } from '../../../components/seal/AsOfBanner.jsx'
import { PlayerNextHero } from './PlayerNextHero.jsx'
import { PlayerNextTiles } from './PlayerNextTiles.jsx'
import { Slot } from './Slot.jsx'
import { OverviewExtras } from './top/OverviewExtras.jsx'
import { HotColdCard } from './top/HotCold.jsx'
import { jumpSections, rolesOf, seedEmpty, shownSections, slotInstances } from './sections.js'
import '../../../styles/player-next/page.css'

// The player page (#1884, docs/player-redesign.md), at /player/{id} since the swap
// (#1898): hero, fact strip, stat tiles, jump bar, and one slot per module. An open
// surface (ADR-0034): nothing here is sealed or gated. Both loaders mount together,
// because they share playerContext only while in flight.
// `tab` is an old tab address ('/player/{id}/stats'): the page scrolls to that tab's
// section once, when it has loaded, so an old link lands where it pointed.
const TAB_SECTION = { stats: 'season', history: 'history' }
const tabSection = (tab, roles) =>
  tab === 'analytics' ? (roles.includes('hitting') ? 'plate-approach' : 'pitches') : TAB_SECTION[tab]

function PlayerNextBody({ id, asOf, sportId, tab }) {
  const core = useAsync(() => loadPlayerCore(id, asOf), [id, asOf])
  const overview = useAsync(() => loadPlayerOverview(id, asOf), [id, asOf])
  useDocumentTitle(core.data?.bio.fullName || null)
  useEffect(() => {
    if (!tab || !core.data || !overview.data) return
    const el = document.getElementById(tabSection(tab, rolesOf(core.data.bio, overview.data.blocks)))
    // The landing is done once: the address becomes the bare page (keeping ?d= and ?s=),
    // so Back or a reload does not scroll the reader away from where they were.
    window.history.replaceState(window.history.state, '', window.location.pathname.replace(/\/(stats|analytics|history)(\/[^/]*)?\/?$/, '') + window.location.search)
    if (!el) return
    return holdSectionInView(el)
  }, [tab, core.data, overview.data])
  // Instance key -> true once that slot's module has said it has no data.
  const [empty, setEmpty] = useState({})
  // The hero tile a rank chip lights: { group, tile }. Held here, stored nowhere.
  // The section a jump-bar tap landed on, and how many landings so far (decision 3):
  // its cards stamp in once per landing. Never set on a cold load, Back or an old address.
  const [landed, setLanded] = useState({ key: null, tick: 0 })
  // The top cards (hero, tiles) stamp in the first time this player's page shows in this page
  // visit; Back inside the app shows them at rest (docs/motion.md, "The one-shot gate"). The
  // answer is read once, at mount. The mark is written when the cards show, so a page that
  // fails to load does not use up the stamp.
  const topKey = viewKey(id, 'top-cards')
  const [still, setStill] = useState(() => hasSeen(topKey))
  const shown = Boolean(core.data && overview.data)
  useEffect(() => {
    if (shown) markSeen(topKey)
  }, [shown, topKey])
  const back = () => window.history.back()
  const gate = AsyncGate({
    // The hero draws from core alone; the rest of the page fills in when overview lands.
    loading: core.loading,
    error: core.error,
    data: core.data,
    screenClass: 'playernext',
    noun: 'player',
    onBack: back,
  })
  if (gate) return gate

  const blocks = overview.data?.blocks ?? []
  const ready = Boolean(overview.data)
  const instances = ready ? slotInstances(rolesOf(core.data.bio, blocks)) : []
  // What the loaded data shows empty, then what the modules have reported.
  const gone = { ...seedEmpty(instances, blocks), ...empty }
  const sections = ready ? shownSections(jumpSections(core.data.bio, blocks), instances, gone) : []
  const markEmpty = (key) => setEmpty((e) => (e[key] ? e : { ...e, [key]: true }))
  // Overview has no slots: its hero and tiles already carry the stamp-in, so it plays again.
  // Replayed in place, not remounted: a remount would fetch the tiles' rank marks again (the
  // rank lines blink) and turn the Age fact back.
  const onLand = (key) => {
    if (motionIsReduced()) return
    if (key === 'overview') {
      // A return visit drew the top at rest. Take that off in this commit, or the replay
      // finds `animation: none` and plays nothing.
      flushSync(() => setStill(false))
      for (const el of document.querySelectorAll('#overview .card--stamp-in')) replayClass(el, 'card--stamp-in')
      return
    }
    setLanded((l) => ({ key, tick: l.tick + 1 }))
  }
  const rows = blocks.filter((b) => b.tiles.length)
  return (
    <LinkScope asOf={asOf} sportId={core.data.sportId ?? sportId ?? null}>
      <div className="screen playernext">
        <SiteHeader />
        <BackBtn onClick={back} />
        <Stack gap="section" className="pnext__page">
          <Stack gap="section" id="overview" className={still ? 'pnext__top--still' : undefined}>
            <PlayerNextHero key={core.data.bio.id} core={core.data} />
            {rows.map((b) => (
              <PlayerNextTiles
                key={b.group}
                block={b}
                playerId={core.data.bio.id}
                name={core.data.bio.fullName}
                position={core.data.bio.posAbbr}
                mlb={(core.data.sportId ?? sportId ?? 1) === 1}
                season={core.data.season}
                label={blocks.length > 1 ? b.title : undefined}
              />
            ))}
            {!ready && (overview.loading ? <Loader /> : <Notice tone="error" action={<Button size="control" skin="outline" onClick={overview.reload}>Try again</Button>}>Couldn’t load this player’s stats.</Notice>)}
            {ready && <HotColdCard
              playerId={core.data.bio.id}
              name={core.data.bio.fullName}
              roles={rolesOf(core.data.bio, blocks)}
              season={core.data.season}
              sportId={core.data.sportId ?? sportId ?? null}
              asOf={asOf}
            />}
            {ready && <OverviewExtras blocks={blocks} season={core.data.season} playerId={core.data.bio.id} cutoff={asOf} />}
          </Stack>
          {ready && <HubTabBar variant="anchor" tabs={sections} ariaLabel="Page sections" hold onLand={onLand} />}
          {sections
            .filter((s) => s.key !== 'overview')
            .map((s) => (
              <Stack key={s.key} as="section" gap="section" id={s.key} className="pnext__section">
                {instances
                  .filter((i) => i.section === s.key && !gone[i.key])
                  .map((i, n) => (
                    <Slot
                      key={i.key}
                      inst={i}
                      bio={rosteredBio(core.data.bio, core.data.rosterStatus)}
                      asOf={asOf}
                      season={core.data.season}
                      onEmpty={markEmpty}
                      stamp={landed.key === s.key ? landed.tick : 0}
                      order={n}
                    />
                  ))}
              </Stack>
            ))}
        </Stack>
        <AsOfBanner asOf={asOf} sportId={sportId} />
        {/* The data credits, small, in the page's foot (Gary, 2026-10-30; ADR-0100 asks for Retrosheet's words). */}
        <footer className="pnext__credits">
          <p>The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at 20 Sunset Rd., Newark, DE 19711.</p>
          <p>Player ids matched through the Chadwick Bureau register (Open Data Commons Attribution License 1.0).</p>
        </footer>
      </div>
    </LinkScope>
  )
}

// Keyed on the player and the cutoff, so a slot's reported-empty state never carries over
// to the next player (App.jsx renders this with no key of its own).
export function PlayerNextPage(props) {
  return <PlayerNextBody key={`${props.id}:${props.asOf ?? ''}`} {...props} />
}
