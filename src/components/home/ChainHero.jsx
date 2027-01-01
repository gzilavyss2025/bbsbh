import { useState } from 'react'
import { useNav, useRouteLink } from '../../lib/nav.js'
import { FEATURED_CHAINS, FEATURED_NAMES, teammatesPath } from '../../lib/teammates/featured.js'
import { Headshot } from '../player/Headshot.jsx'
import { PlayerLink } from '../player/PlayerLink.jsx'
import { SiteSearchModal } from '../chrome/SiteSearch.jsx'
import { Button } from '../ui/control/Button.jsx'
import { Door } from '../ui/control/Door.jsx'
import { Cluster } from '../ui/layout/Cluster.jsx'
import { Stack } from '../ui/layout/Stack.jsx'
import { Band } from './Band.jsx'
import { COPY } from './copy.js'

const COUNT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
// The active players in the chains. In a lockout their photo is not shown, and the club's logo
// stands in (lib/headshot/lockout.js), so the frame needs to know the club.
const CLUB = { 660271: 119, 665742: 121, 694973: 134, 457705: 134 }
// Two players Headshot cannot draw: MLB has no photo of Mueller, and Henderson's sits at an address
// it does not try. Naming them skips its tries, two seconds apiece.
const NO_PHOTO = 119478
const PHOTO = {
  115749: 'https://img.mlbstatic.com/mlb-photos/image/upload/w_320,q_auto:best/v1/people/115749/headshot/67/current',
}
const who = (id) => ({ id, name: FEATURED_NAMES[id] })
const last = (name) => name.replace(/ Jr\.$/, '').split(' ').at(-1)
// 'Braves 1935' (the data's label) as a reader says it.
const spoken = (label) => label.replace(/^(.*) (\d{4})$/, '$2 $1')

// The hero: a chain of teammates from one great to another, two more to switch to, and the
// pickers that open any pair on /teammates.
export function ChainHero() {
  const navigate = useNav()
  const linkProps = useRouteLink()
  const [at, setAt] = useState(0)
  const [picks, setPicks] = useState([null, null])
  const [open, setOpen] = useState(null)
  const chain = FEATURED_CHAINS[at]
  const from = who(chain[0])
  const to = who(chain.at(-1))
  const ready = picks[0] && picks[1]

  return (
    <Band tone="tint" className="hl-hero">
      <Stack gap="loose" className="hl__stack">
        <h1 className="hl-hero__title">{COPY.hero.title(from.name, to.name, COUNT[(chain.length - 1) / 2])}</h1>
        <p className="hl__prose">{COPY.hero.body}</p>
        <Cluster role="group" aria-label="Pick a chain">
          {FEATURED_CHAINS.map((c, i) => (
            <Button key={c[0]} pressed={i === at} onClick={() => setAt(i)}>
              {last(who(c[0]).name)} to {last(who(c.at(-1)).name)}
            </Button>
          ))}
        </Cluster>
        <ol className="hl-chain">
          {chain.map((id, i) => i % 2 === 0 && (
            <li key={id} className="hl-chain__step">
              <PlayerLink id={id} name={FEATURED_NAMES[id]} className="hl-chain__card">
                {PHOTO[id] ? (
                  <span className="shot hl-chain__shot"><img src={PHOTO[id]} alt="" decoding="async" /></span>
                ) : (
                  <Headshot
                    personId={id === NO_PHOTO ? null : id}
                    name={FEATURED_NAMES[id]}
                    teamId={CLUB[id] ?? null}
                    className="hl-chain__shot"
                  />
                )}
                <span className="hl-chain__name">{FEATURED_NAMES[id]}</span>
              </PlayerLink>
              {chain[i + 1] && <span className="hl-chain__link">{spoken(chain[i + 1])}</span>}
            </li>
          ))}
        </ol>
        <Door className="hl__door" {...linkProps(teammatesPath(from, to))}>{COPY.hero.link}</Door>
        <Cluster gap="base" className="hl-hero__pick">
          {COPY.hero.fields.map((label, slot) => (
            <Stack gap="tight" key={label} className="hl-hero__field">
              <span className="hl-hero__label">{label}</span>
              <Button aria-label={`${label}: ${picks[slot]?.name ?? COPY.hero.empty}`} onClick={() => setOpen(slot)}>
                {picks[slot]?.name ?? COPY.hero.empty}
              </Button>
            </Stack>
          ))}
          <Button skin="ink" disabled={!ready} onClick={() => navigate(teammatesPath(...picks))}>{COPY.hero.button}</Button>
        </Cluster>
      </Stack>
      {open !== null && (
        <SiteSearchModal
          onClose={() => setOpen(null)}
          pick={{
            label: 'Pick a player',
            placeholder: 'Search players',
            accept: (person) => person.id !== picks[1 - open]?.id,
            onPick: (person) => {
              setPicks((p) => p.map((x, i) => (i === open ? { id: person.id, name: person.name } : x)))
              setOpen(null)
            },
          }}
        />
      )}
    </Band>
  )
}
