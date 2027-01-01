import { useRouteLink } from '../../lib/nav.js'
import { Door } from '../ui/control/Door.jsx'
import { Stack } from '../ui/layout/Stack.jsx'

// One full-width section. `tone` names its ground: paper (none), tint, card, wash, marker or ink.
export function Band({ tone, className = '', children, ...rest }) {
  return (
    <section className={`hl__band${tone ? ` hl__band--${tone}` : ''} ${className}`.trim()} {...rest}>
      <div className="hl__in">{children}</div>
    </section>
  )
}

// A section that is one finding: the words and the door onto its report, beside the picture.
export function Finding({ tone, words, path, children }) {
  const linkProps = useRouteLink()
  return (
    <Band tone={tone}>
      <div className="hl__split">
        <Stack gap="loose" className="hl__stack">
          <h2 className="hl__title">{words.title}</h2>
          <p className="hl__prose">{words.body}</p>
          <Door className="hl__door" {...linkProps(path)}>{words.link}</Door>
        </Stack>
        {children}
      </div>
    </Band>
  )
}
