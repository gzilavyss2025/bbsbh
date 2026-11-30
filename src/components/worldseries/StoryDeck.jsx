import { useEffect, useState } from 'react'
import '../../styles/worldseries/deck.css'
import { TEAM_COLOR_PAIRS } from '../../lib/colors/brandColors.js'
import { PlayerLink } from '../player/PlayerLink.jsx'
import { ChampionSlide } from './ChampionSlide.jsx'
import { LockoutCard } from '../lockout/LockoutCard.jsx'
import { lockoutView } from '../lockout/lockout.js'

// The offseason's top stories, hand-entered until a feed carries them (Gary, 2026-11-23).
const STORIES = [
  { kind: 'signing', season: 2026, id: 'skubal-mets', tab: 'Skubal to the Mets', playerId: 669373, photo: '/art/stories/skubal-mets.webp', name: 'Tarik Skubal', teamId: 121,
    head: 'Skubal joins the Mets', terms: [['9', 'years'], ['$450M', 'total'], ['$50M', 'a year']],
    note: 'leaves the Dodgers with two Cy Young Awards and the richest contract a pitcher has ever signed.' },
]
const ROTATE_MS = 8000
// The signing's art, given by Gary (ESPN, Nov. 19, 2026), stored in public/art/stories.

// A signing reads like a back-page photo: the art full bleed, the headline set on it, and the deal
// below as a scorebook line of three figures on paper.
function SigningSlide({ s }) {
  const pair = TEAM_COLOR_PAIRS[s.teamId]
  return (
    <article className="deck-sign" style={pair ? { '--club-a': pair[0], '--club-b': pair[1] } : undefined} aria-label={s.head}>
      <div className="deck-sign__photo">
        <img src={s.photo} alt="" loading="lazy" decoding="async" />
        <div className="deck-sign__cap">
          <h2 className="deck-sign__head">{s.head}</h2>
        </div>
      </div>
      <div className="deck-sign__deal">
        <dl className="deck-sign__terms">
          {s.terms.map(([v, k]) => <div key={k}><dd>{v}</dd><dt>{k}</dt></div>)}
        </dl>
        <p className="deck-sign__note"><PlayerLink id={s.playerId}>{s.name}</PlayerLink> {s.note}</p>
      </div>
    </article>
  )
}

// The home slate's offseason hero: the World Series first, then the winter's top stories, one at a
// time, with an arrow on each side. It turns every 8 seconds, pausing while a pointer or focus is on it;
// never under reduced motion.
export function StoryDeck({ bracket, winter }) {
  // A winter's stories show only beside that season's champion.
  // The lockout leads while it is news (Gary, 2026-11-30); it drops out on Opening Day.
  const lockout = winter && lockoutView(winter.today, winter.openingDay) ? [{ id: 'lockout', tab: 'Lockout' }] : []
  const slides = [...lockout, { id: 'ws', tab: 'World Series' }, ...STORIES.filter((s) => s.season === bracket.season)]
  const [rawAt, setAt] = useState(0)
  // The lockout slide drops out on Opening Day; wrap so an open page never lands past the end.
  const at = rawAt % slides.length
  // Hover and focus each pause it; a touch ends with pointerleave while focus stays inside, so the
  // two are kept apart. Paused stops it for good (WCAG 2.2.2), as does using an arrow.
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const [paused, setPaused] = useState(false)
  const held = hover || focus || paused
  useEffect(() => {
    if (held || slides.length < 2 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const t = setTimeout(() => setAt((i) => (i + 1) % slides.length), ROTATE_MS)
    return () => clearTimeout(t)
  }, [at, held, slides.length])
  return (
    <section className="deck" aria-roledescription="carousel" aria-label="Top offseason stories"
      onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false) }}>
      <div className="deck__slides">
        {slides.map((s, i) => (
          <div key={s.id} className="deck__slide" aria-hidden={i !== at} inert={i !== at} data-on={i === at || undefined}>
            {s.id === 'lockout' ? <LockoutCard winter={winter} /> : s.id === 'ws' ? <ChampionSlide bracket={bracket} /> : <SigningSlide s={s} />}
          </div>
        ))}
      </div>
      {slides.length > 1 && ['prev', 'next'].map((dir) => (
        <button key={dir} type="button" className={`deck__arrow deck__arrow--${dir}`}
          aria-label={dir === 'prev' ? 'Previous story' : 'Next story'}
          onClick={() => { setPaused(true); setAt((i) => (i + (dir === 'prev' ? slides.length - 1 : 1)) % slides.length) }}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="3"><path d={dir === 'prev' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>
        </button>
      ))}
      {slides.length > 1 && (
        <button type="button" className="deck__pause" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
          {paused ? 'Play' : 'Pause'}
        </button>
      )}
    </section>
  )
}
