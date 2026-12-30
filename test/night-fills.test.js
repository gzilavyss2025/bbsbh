// A fill that stays bright at night never carries ink that inverts (ADR-0130, --text-on-bright).
// check-contrast.mjs proves token PAIRS; this reads the CSS and proves the rules use them. Without
// it, `background: var(--marker); color: var(--text-heading)` is 1.5:1 at night with lint green.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import postcss from 'postcss'

const SRC = join(import.meta.dirname, '..', 'src')
const files = readdirSync(SRC, { recursive: true }).filter((f) => f.endsWith('.css') && !f.startsWith('tokens')).map((f) => join(SRC, f))

const BRIGHT = /^var\(--(marker|award-line|field-mint|field-outfield|field-dirt|field-infield|winprob-line)\)$/
const INVERTS = /var\(--(text-(heading|body|muted|caption)|ink-\d|navy|accent-primary|text-on-ink[\w-]*)\)/
const INK = /var\(--(surface-stamped-ink|ink-0|navy|accent-primary)\)/

const rules = files.flatMap((file) => {
  const out = []
  postcss.parse(readFileSync(file, 'utf8')).walkRules((rule) => {
    const get = (...props) => rule.nodes.filter((n) => n.type === 'decl' && props.includes(n.prop)).at(-1)?.value ?? ''
    out.push({ at: `${relative(SRC, file)} ${rule.selector}`, bg: get('background', 'background-color'), color: get('color') })
  })
  return out
})

test('a rule that fills with a bright colour does not write on it in ink that inverts', () => {
  assert.deepEqual(rules.filter((r) => BRIGHT.test(r.bg) && INVERTS.test(r.color)).map((r) => r.at), [])
})

test('a rule that fills with ink does not write on it in the plain marker', () => {
  assert.deepEqual(rules.filter((r) => INK.test(r.bg) && r.color === 'var(--marker)').map((r) => r.at), [])
})

test('a highlighter stroke under a figure reads the stroke token', () => {
  const strokes = rules.filter((r) => /linear-gradient\(transparent \d+%, var\(--(marker|field-infield)\)/.test(r.bg))
  assert.deepEqual(strokes.map((r) => r.at), [])
})
