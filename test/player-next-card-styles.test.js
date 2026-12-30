// The styles of the player page's Command map and On the Mound cards. Both build some class
// names at runtime (`command__cell--h${step}`, `mound__swatch${mod}`), so a search for the full
// name finds only the CSS, and a cleanup once listed eight of those live rules as dead (PR 3247).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import postcss from 'postcss'
import { ruleBody, stripComments } from './helpers/css.js'
import { commandModView } from '../src/screens/player/next/modules/command/commandModView.js'

const SRC = join(import.meta.dirname, '..', 'src')
const read = (rel) => readFileSync(join(SRC, rel), 'utf8')
const jsx = (rel) => read(`screens/player/next/modules/${rel}`)
const css = (name) => stripComments(read(`styles/player-next/pitcher/${name}.css`))

// Every heat step the view can give a cell: 25 cells, from none to the busiest one.
const STEPS = (() => {
  const cells = Array.from({ length: 25 }, (_, i) => i * 4)
  const view = commandModView({ mlb: { FF: { R: { cells } } } })
  return [...new Set(view.cells.map((c) => c.step))].sort()
})()
// The chart key's kinds, from the card's own list: ['--relief', 'Relief', …].
const KEY_MODS = [...jsx('mound/index.jsx').matchAll(/\['(--\w+)',/g)].map((m) => m[1])

const CARDS = [
  {
    name: 'command',
    files: ['command/index.jsx', 'command/CommandMapSvg.jsx'],
    built: { 'command__cell--h': STEPS.map((s) => `command__cell--h${s}`) },
    // Step 0 is a cell with no pitches: the plain cell, no ink.
    noRule: ['command__cell--h0'],
  },
  {
    name: 'mound',
    files: ['mound/index.jsx'],
    built: { mound__swatch: ['mound__swatch', ...KEY_MODS.map((m) => `mound__swatch${m}`)] },
    // A plain wrapper: only its --track form is styled.
    noRule: ['mound__block'],
  },
]

const drawnBy = ({ name, files, built }) => {
  const names = files.flatMap((f) => jsx(f).match(new RegExp(`(?<![\\w-])${name}(?:__|--)[\\w-]+`, 'g')))
  return new Set(names.flatMap((n) => built[n] ?? [n]))
}
const styledIn = (name) => {
  const out = new Set()
  postcss.parse(css(name)).walkRules((r) => {
    for (const m of r.selector.matchAll(new RegExp(`\\.(${name}(?:__|--)[\\w-]+)`, 'g'))) out.add(m[1])
  })
  return out
}

test('the built names are the ones the cards draw today', () => {
  assert.deepEqual(STEPS, [0, 1, 2, 3, 4, 5])
  assert.deepEqual(KEY_MODS, ['--relief', '--post', '--last'])
})

for (const card of CARDS) {
  test(`${card.name}: every class the card draws has a rule`, () => {
    const styled = styledIn(card.name)
    assert.deepEqual([...drawnBy(card)].filter((c) => !styled.has(c)), card.noRule)
  })

  test(`${card.name}: every rule is for a class the card draws`, () => {
    const drawn = drawnBy(card)
    assert.deepEqual([...styledIn(card.name)].filter((c) => !drawn.has(c)), [])
  })
}

test('command: each heat step is darker than the one before', () => {
  const ink = STEPS.filter(Boolean).map((s) => Number(ruleBody(css('command'), `.command__cell--h${s}`)?.match(/var\(--ink-0\) (\d+)%/)?.[1]))
  assert.equal(ink.length, 5)
  for (const [i, pct] of ink.entries()) assert.ok(pct > (ink[i - 1] ?? 0), `step ${i + 1}: ${ink}`)
})

test('mound: each swatch in the key looks like the bar it names', () => {
  const sheet = css('mound')
  const decl = (sel, prop) => ruleBody(sheet, sel)?.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`))?.[1]
  // The hatch is drawn finer on the small swatch, so compare it without its sizes.
  const paint = (sel, prop) => decl(sel, prop)?.replace(/\d+px/g, '')
  for (const [mod, prop] of [['', 'background'], ['--relief', 'background'], ['--post', 'border-top'], ['--last', 'background']]) {
    assert.ok(paint(`.mound__bar${mod}`, prop), `.mound__bar${mod} has a ${prop}`)
    assert.equal(paint(`.mound__swatch${mod}`, prop), paint(`.mound__bar${mod}`, prop), mod || 'plain')
  }
  assert.ok(decl('.mound__avg', 'border-top'))
  assert.equal(decl('.mound__swatch--avg', 'border-top'), decl('.mound__avg', 'border-top'))
})
