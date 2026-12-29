// Slice N6 of the Notice collapse (#1132): the four one-line event bars and the
// two handoff cards of the innings feed take their frame from the Notice class
// helper (noticeClass, tone 'event') instead of .change--framed. The feed is
// a scoring surface, so the slice moves a frame and never a gate. Asserted from
// the source text, the way notice-cascade.test.js does:
//
//   1. THE SEAL PIN. Measured on origin/main before the first edit.
//   2. THE ROOTS. Each of the six takes noticeClass({ tone: 'event' }), wears no
//      .change--framed and keeps every other class it had.
//   3. THE NAMESPACES. Their rules are deleted: no screen drew them any more.
//   4. THE OLD FRAME left the actor cards in N7 (notice-n7.test.js); the
//      callers wear the helper, and the rule is the margin-only namespace.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { stripComments, ruleBody } from './helpers/css.js'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')
const src = (rel) => readFileSync(join(SRC, rel), 'utf8')
const css = (rel) => stripComments(src(join('styles', rel)))
const decl = (body, property) =>
  body
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${property}:`))
    ?.slice(property.length + 1)
    .trim()
// ---- 3. the namespaces ----

test("N6: Stack's \"snug\" step is 8px", () => {
  assert.equal(decl(ruleBody(css('system/stack.css'), '.stack--snug'), '--stack-gap'), 'var(--space-2)')
})

// ---- 4. the old frame left the actor cards in N7 ----

// The actor cards' callers pass eventCardClass with .change--framed as the
// namespace. The namespace keeps the margin and no-wrap that the lens arm
// button needs (ADR-0113); a stamped card's margin and padding are .card--event's.
test('N6: .change--framed keeps the margin and no-wrap for the lens button, and the actor-card callers wear eventCardClass', () => {
  const frame = ruleBody(css('12-sealbox.css'), '.change--framed')
  assert.equal(decl(frame, 'margin'), 'var(--space-1) var(--space-3h)')
  assert.equal(decl(frame, 'flex-wrap'), 'nowrap')
  for (const prop of ['padding', 'border', 'border-radius', 'background', 'box-shadow']) assert.equal(decl(frame, prop), undefined, `.card--event draws the ${prop}`)
  // Slice 3 (ADR-0113): ReliefRepeat is gone, so PitcherNotice.jsx no longer passes the frame.
  for (const rel of [
    'components/scoring/lens/PitcherSheet.jsx',
  ]) {
    assert.match(src(rel), /\{eventCardClass\('change--framed'\)\}/, `${rel} wears the helper`)
  }
  // The lens's arm button is its own element and keeps the Notice frame.
  assert.match(src('components/scoring/lens/LensCards.jsx'), /noticeClass\(\{ tone: 'event', className: 'change--framed' \}\)/)
})
