// The styles of the player page's cards (src/screens/player/next/). Some class names are built at
// runtime (`command__cell--h${step}`, `mound__swatch${mod}`), so a search for the full name finds
// only the CSS, and a cleanup once listed eight of those live rules as dead (PR 3247). Every built
// name is in BUILT below, with the values the code can give it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import postcss from 'postcss'
import { ruleBody, stripComments } from './helpers/css.js'
import { tone } from '../src/api/around-the-game/runValue.js'
import { commandModView } from '../src/screens/player/next/modules/command/commandModView.js'
import { typeOf } from '../src/screens/player/next/modules/contact/contactView.js'
import { TAG_SIDE } from '../src/screens/player/next/modules/innings/inningsView.js'
import { tierOf } from '../src/screens/player/next/modules/percentile/percentileView.js'

const SRC = join(import.meta.dirname, '..', 'src')
const NEXT = 'screens/player/next'
const read = (rel) => readFileSync(join(SRC, rel), 'utf8')
const filesIn = (dir, ext) => readdirSync(join(SRC, dir), { recursive: true }).filter((f) => ext.test(f)).map((f) => `${dir ? `${dir}/` : ''}${f.replaceAll('\\', '/')}`)
const css = (name) => stripComments(read(`styles/player-next/pitcher/${name}.css`))
// The code without its comments, so a class that only a comment names is not "drawn".
const code = (rel) => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

const uniq = (list) => [...new Set(list)]
// The first strings of a constant's pairs, or an object's keys: const X = [['hit', …]] or { hit: … }.
const keysOf = (rel, name) => {
  const text = code(`${NEXT}/${rel}`).split(new RegExp(`const ${name} = (?=[[{])`))[1]
  let depth = 0
  const end = [...text].findIndex((ch) => (depth += '[{'.includes(ch) ? 1 : ']}'.includes(ch) ? -1 : 0) === 0)
  return [...text.slice(0, end).matchAll(text[0] === '[' ? /\[\s*'([\w-]*)',/g : /[{,]\s*(\w+):/g)].map((m) => m[1])
}
// The values a field is given in a view: tone: 'debut'.
const fieldOf = (rel, field) => uniq([...code(rel).matchAll(new RegExp(`\\b${field}: '(\\w+)'`, 'g'))].map((m) => m[1]))

// Every heat step the view can give a cell: 25 cells, from none to the busiest one.
const STEPS = (() => {
  const cells = Array.from({ length: 25 }, (_, i) => i * 4)
  const view = commandModView({ mlb: { FF: { R: { cells } } } })
  return uniq(view.cells.map((c) => c.step)).sort()
})()
const BALL_TYPES = [0, 15, 30, 60].map(typeOf)

// The built names: the part before `${`, the values that follow it, and in `plain` the values
// with no rule of their own, because the base class already draws them.
const BUILT = {
  'batlog__score--': { values: ['W', 'L', 'T'], plain: ['T'] },
  'batlog__seg--': { values: keysOf('modules/batlog/index.jsx', 'SEGS') },
  'cnext__bar--': { values: ['paid', 'left', 'gap'], plain: ['paid'] },
  'cnext__st--': { values: keysOf('modules/contract/contractView.js', 'LABEL') },
  'command__cell--h': { values: STEPS, plain: [0] },
  'fchart__fill--': { values: ['good', 'bad'] },
  // An out, and a ball with no launch angle, keep the plain dot.
  'fcontact__dot--': { values: [...keysOf('modules/contact/contactView.js', 'RESULT_NAMES'), ...BALL_TYPES, 'none'], plain: ['out', 'none'] },
  // Two names for one animation, so a replay starts it again: `a` is the base one.
  'fcontact__dots--': { values: ['a', 'b'], plain: ['a'] },
  'fouls__seg--': { values: uniq([...keysOf('modules/fouls/foulsView.js', 'ENDS'), ...keysOf('modules/pfouls/pfoulsView.js', 'ENDS')]) },
  logtable__: { values: uniq(['batlog/index.jsx', 'batlog/batlogView.js', 'pitchlog/index.jsx'].flatMap((f) => fieldOf(`${NEXT}/modules/${f}`, 'card'))) },
  mound__swatch: { values: keysOf('modules/mound/index.jsx', 'kinds') },
  'moves__row--': { values: ['il', ...fieldOf('api/person/transactions.js', 'tone')], plain: ['move'] },
  'pctl__fill--': { values: uniq([0, 50, 100].map((p) => tierOf(p).tier)) },
  'pitchlog__dec--': { values: ['W', 'L', 'SV', 'ND'], plain: ['SV', 'ND'] },
  'pitchlog__hi--': { values: keysOf('modules/pitchlog/index.jsx', 'HI') },
  'pitchlog__result--': { values: ['W', 'L', 'T'], plain: ['T'] },
  'pitchlog__score--': { values: ['W', 'L', 'T'], plain: ['T'] },
  // The hot callout is the base look.
  'pnext-hc__item--': { values: ['hot', 'cold'], plain: ['hot'] },
  'pnext-inn__tag--': { values: uniq(Object.values(TAG_SIDE)) },
  'prospects__row--': { values: fieldOf(`${NEXT}/modules/prospects/prospectsView.js`, 'tone'), plain: ['rank'] },
  'runvalue__bar--': { values: ['up', 'down'] },
  'runvalue__num--': { values: [5, -5, 0].map(tone) },
  // One part for a pitcher, three for a hitter, four for a two-way player.
  'runvalue__parts--': { values: [1, 3, 4], plain: [1, 3] },
  'splitsmod__grid--': { values: ['slash', 'era'] },
}

// Written in full and drawn, with no rule by design: a wrapper, or a base name whose variants
// carry the style. A new name here needs that reason; otherwise its rule is missing.
const NO_RULE = [
  'arsenal__detail', 'arsenal__path', 'cnext__rank', 'fchart__fill', 'fcontact--wait', 'fcontact__dots',
  'fcontact__player', 'fcontact__zones', 'fform--wait', 'flight__info', 'fouls__block', 'fouls__stat',
  'fplate__focus', 'fplate__mix', 'fplate__zone', 'fstretch__end', 'mound__block', 'pctl__axis-name',
  'pitchlog__totals', 'pnext__hero', 'prospects__weekrank', 'splitsmod__door--list', 'spray__art',
  'target__cloud', 'target__ledger',
]

// Every class name in the code that has a `__` or a `--`, and whether `${` builds the rest of it.
// `name${on ? ' name--on' : ''}` adds a second whole name, so it is not a built one.
const namesIn = (rel) =>
  [...code(rel).matchAll(/(?<![\w-])([a-z][\w-]*(?:__|--)[\w-]*)(?=(?:\$\{([^}`]*))?)/g)].map(([, name, expr]) => ({
    name,
    built: expr !== undefined && (/[-_]$/.test(name) || /^[\w.]+$/.test(expr)),
  }))
const styledIn = (sheets) => {
  const out = new Set()
  for (const f of sheets) {
    postcss.parse(stripComments(read(f))).walkRules((r) => {
      // The motion lab restyles the cards inside its own frame; that is not the card's rule.
      if (r.selector.includes('.animlab')) return
      for (const m of r.selector.matchAll(/\.([a-zA-Z][\w-]*)/g)) out.add(m[1])
    })
  }
  return out
}

const CARD_CODE = filesIn(NEXT, /\.jsx?$/)
const drawn = CARD_CODE.flatMap(namesIn)
const styled = styledIn(filesIn('', /\.css$/))

test('the built names are the ones the cards draw today', () => {
  assert.deepEqual(STEPS, [0, 1, 2, 3, 4, 5])
  assert.deepEqual(BUILT.mound__swatch.values, ['', '--relief', '--post', '--last'])
})

test('every name a card builds at runtime is in BUILT, and BUILT holds no other', () => {
  assert.deepEqual(uniq(drawn.filter((n) => n.built).map((n) => n.name)).sort(), Object.keys(BUILT).sort())
})

test('every built name has a rule, except the values the base class draws', () => {
  for (const [name, { values, plain = [] }] of Object.entries(BUILT)) {
    assert.ok(values.length > 1, `${name} has its values`)
    assert.deepEqual(values.filter((v) => !styled.has(`${name}${v}`)).sort(), [...plain].sort(), name)
  }
})

test('the two Foul balls cards each colour every way a plate appearance ends', () => {
  // One set of names, two sheets: a hitter's walk is good, a pitcher's is bad.
  const own = (sheet, scope) => {
    const rules = stripComments(read(`styles/player-next/${sheet}.css`))
    return BUILT['fouls__seg--'].values.filter((v) => !ruleBody(rules, `${scope}.fouls__seg--${v}`)?.includes('background'))
  }
  assert.deepEqual(own('batter/fouls', ''), [])
  assert.deepEqual(own('pitcher/pfouls', '.pfouls '), [])
})

test('every class a card writes in full has a rule', () => {
  const whole = uniq(drawn.filter((n) => !n.built).map((n) => n.name))
  assert.deepEqual(whole.filter((c) => !styled.has(c)).sort(), NO_RULE)
})

test('every rule in the cards\' sheets is for a class the app draws', () => {
  // The cards also restyle shared parts (Segmented, FactGrid), so the whole app counts as drawing,
  // except the motion lab, which copies the cards' markup.
  const app = filesIn('', /\.jsx?$/).filter((f) => !f.startsWith('screens/animlab/'))
  const words = new Set(app.flatMap((f) => code(f).match(/[a-zA-Z][\w-]*/g) ?? []))
  const built = new Set(Object.entries(BUILT).flatMap(([name, { values }]) => values.map((v) => `${name}${v}`)))
  const sheets = [...filesIn('styles/player-next', /\.css$/), ...filesIn(NEXT, /\.css$/)]
  assert.deepEqual([...styledIn(sheets)].filter((c) => !words.has(c) && !built.has(c)), [])
})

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
