import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { headshotSources, isMlbTeamId, teamLogoUrl, teamTileLogoUrl, teamTintColor, teamLogoTileColor } from '../../lib/teams.js'
import { HEADSHOT_CROSS_ORIGIN } from '../../lib/headshot/retry.js'
import { logHeadshotEvent } from '../../lib/headshot/log.js'
import { useHeadshotStep, useImgReady } from '../../hooks/images/useHeadshotStep.js'

// A person's headshot, keyed by the person id we already carry. Walks a
// fallback chain, each rung using the CDN WITHOUT its `d_people:generic`
// default-image transform so a personId with no photo on file 404s (rather
// than silently rendering the CDN's own gray silhouette) and the miss can
// degrade to the next rung. The ordered PHOTO rungs come from
// `headshotSources` (lib/teams/headshots.js — see its comments for the full policy):
//   • players (default): silo, then milb ONLY for a MiLB/unknown club. The
//       silo is the 1:1 transparent studio cutout the floating-cutout
//       treatment is drawn for; milb is a real, recent minor-league face for a
//       prospect whose silo 404s. A CONFIRMED MLB player gets silo only — his
//       milb variant is a years-old wrong-cap prospect photo, so a momentary
//       silo miss degrades to the club logo below, never that stale shot.
//     Every player then tries the coach photo last: a retired player now on a
//     staff has one when he has no silo.
//   • coaches/managers (`coach`): the `{code}/coach` variant only — a coaching
//       personId has NO silo/milb (both 404).
// Then, shared by all:
//   • team logo — a real photo of the club he's with beats a faceless generic
//      silhouette when we have no face at all.
//   • monogram — when there's no teamId either.
// A true network error takes the same path. The page's <h1> names the person,
// so the image is aria-hidden. The silo art is cover-cropped to the .shot
// frame's 3:4 top-center (see .shot img) so the head is never clipped; the
// milb and coach photos (~2:3 portraits) reframe the same way, head near the top.
//
// `teamId` (optional) also fills the frame with a soft 0.22-alpha wash of
// that club's brand color — the original Former Teammates treatment, now used
// everywhere a headshot takes a teamId. A MiLB (or unknown) club has no
// color, so it degrades to the transparent frame. The tint is dropped on the
// monogram fallback, whose graphite letter needs the light inset chip for
// contrast.
//
// `onDark` (optional) is for a photo slot on a dark card: a logo tile there keeps
// its light chip, not the club's wash, which went navy on navy (teamLogoTileColor).
//
// `logoUrl` (optional) is the mark to show with no photo when no club fits: a
// free agent belongs to no club, so his card shows MLB's mark (Gary, 2026-12-02).
//
// `tint` (optional, default true) turns that wash off for a card that wants the
// bare cutout on its own paper (the stamped due-up card).
//
// `isMlb` (optional) decides the milb-rung gate (see headshotSources). It
// defaults to whether `teamId` is a current MLB club — correct for the many
// callers whose teamId IS the player's real team. The few that pass a parent
// MLB org for a prospect (his card tints with the org but he's not a
// major-leaguer) pass `isMlb` explicitly from his ACTUAL team so he keeps the
// milb rung.
//
// `fallbackTeamId` (optional) is a SECOND team to try `teamLogoUrl` on if
// `teamId`'s own mark 404s, tried before the monogram — the player hover
// card's own need: a MiLB affiliate's mark can be missing from the CDN, and
// the parent MLB org's mark is a better miss than a bare initial. Absent for
// every other caller, which is what keeps this rung invisible to them (their
// primary mark practically always resolves, since it's usually the player's
// own MLB club).
export function Headshot({
  personId,
  name,
  teamId = null,
  fallbackTeamId = null,
  coach = false,
  isMlb,
  className = '',
  onFallback,
  hideFallback = false,
  tint = true,
  onDark = false,
  logoUrl: ownLogo = null,
}) {
  // Ordered photo-source URLs for this person; each gets two tries, then the
  // chain falls through to logo/monogram below. The rung
  // policy (which of silo/milb/coach, and in what order) lives in
  // headshotSources so it can be unit-tested without a DOM.
  const mlb = isMlb ?? isMlbTeamId(teamId)
  const sources = headshotSources(personId, { coach, mlb })
  // 'primary' -> teamId's own mark; 'fallback' -> fallbackTeamId's; 'failed'
  // -> neither loaded, render the monogram.
  const [logoStage, setLogoStage] = useState('primary')
  // Reset the fallback progress when the identity this shot describes changes
  // — computed during render (React's documented "adjust state while
  // rendering" escape hatch), not in an effect, so there's no extra
  // stale-photo render before the reset takes effect.
  const identityKey = `${personId}|${teamId}|${fallbackTeamId}|${coach}|${mlb}`
  const [prevIdentityKey, setPrevIdentityKey] = useState(identityKey)
  if (identityKey !== prevIdentityKey) {
    setPrevIdentityKey(identityKey)
    setLogoStage('primary')
  }
  // Each photo source gets two tries (a retry after a pause) before the chain
  // moves on — see headshot/retry.js.
  const stepInfo = { component: 'Headshot', personId, teamId, hasName: Boolean(name) }
  const { url: photoUrl, onError: onPhotoError } = useHeadshotStep(identityKey, sources, stepInfo)

  // A single-letter monogram fallback, not a re-uppercase of displayed text.
  const monogram = (name ?? '').trim().charAt(0).toUpperCase() || '?' // caps-js-exempt
  const bg = teamTintColor(teamId)
  const logoTeamId =
    logoStage === 'primary' ? teamId : logoStage === 'fallback' ? fallbackTeamId : null
  // The club logo is the BASE layer: it shows from the first paint, and the
  // photo takes over once it has actually loaded. So a slow, failed or
  // retrying photo is never an empty frame or a broken-image glyph. The silo
  // is a transparent cutout, so the logo is dropped (not left underneath) when
  // the photo shows.
  // A caller with `hideFallback` draws its own logo, so it gets no underlay.
  const logoCandidate =
    ownLogo && logoStage === 'primary' ? ownLogo : logoTeamId ? (teamTileLogoUrl(logoTeamId) ?? teamLogoUrl(logoTeamId)) : null
  const underlayUrl = hideFallback ? null : logoCandidate
  // `logoUrl` keeps its old meaning for the callbacks and log below: the logo
  // is what's DRAWN because there is no photo.
  const logoUrl = !photoUrl ? logoCandidate : null
  const photoReady = useImgReady(photoUrl)
  const logoReady = useImgReady(underlayUrl)
  const photoShown = Boolean(photoUrl) && photoReady.pending === undefined
  const showLogo = Boolean(underlayUrl) && !photoShown
  // The logo's own ground: the brand wash, or a club's dark where the wash hides its mark.
  const logoBg = teamLogoTileColor(logoTeamId, { wash: !onDark })

  // Optional: lets a caller react to "no real photo" — e.g. moving a detail
  // normally anchored to the photo (a position tag) into plain text instead
  // once we're down to the logo/monogram. Read via a ref so a fresh inline
  // arrow function passed every parent render doesn't retrigger the effect.
  const onFallbackRef = useRef(onFallback)
  useLayoutEffect(() => {
    onFallbackRef.current = onFallback
  })
  useEffect(() => {
    onFallbackRef.current?.(photoUrl ? null : logoUrl ? 'logo' : 'monogram')
  }, [photoUrl, logoUrl])
  // Issue #1446's trace: note every time a real face is NOT what's drawn.
  useEffect(() => {
    if (photoUrl || (logoUrl && !personId)) return
    logHeadshotEvent({ kind: logoUrl ? 'logo-shown' : 'monogram-shown', ...stepInfo, shown: logoUrl ? 'logo' : monogram })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stepInfo is rebuilt each render; these are its inputs
  }, [photoUrl, logoUrl, personId, teamId, name])

  // The caller has its own plan for a missing photo (e.g. a clean full
  // TeamLogo instead of this boxed/clipped one) — still report via onFallback
  // above, just render nothing of our own.
  if (!photoUrl && hideFallback) return null
  if (!photoUrl && !underlayUrl) {
    return (
      <span className={`shot shot--fallback ${className}`} aria-hidden="true">
        {monogram}
      </span>
    )
  }

  return (
    <span
      className={`shot ${showLogo ? 'shot--logo ' : ''}${className}`}
      style={tint && (showLogo ? logoBg : bg) ? { backgroundColor: showLogo ? logoBg : bg } : undefined}
      aria-hidden="true"
    >
      {photoUrl && (
        <img
          key={photoUrl}
          src={photoUrl}
          alt=""
          loading="lazy"
          decoding="async"
          data-pending={photoReady.pending}
          onLoad={photoReady.onLoad}
          onError={onPhotoError}
          crossOrigin={HEADSHOT_CROSS_ORIGIN}
          aria-hidden="true"
        />
      )}
      {showLogo && (
        <img
          key={underlayUrl}
          src={underlayUrl}
          alt=""
          loading="lazy"
          decoding="async"
          data-pending={logoReady.pending}
          onLoad={logoReady.onLoad}
          onError={() =>
            setLogoStage((st) => (st === 'primary' && fallbackTeamId ? 'fallback' : 'failed'))
          }
          aria-hidden="true"
        />
      )}
    </span>
  )
}
