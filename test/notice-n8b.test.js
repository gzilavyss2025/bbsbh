// Slice N8b of the Notice collapse (#1132, ADR-0084): the parts of the four
// one-line event bars (mound visit, ejection, baserunning event, in-feed
// delay) change their prefix from `pitchernotice` to `change`. A pure rename.
// The innings viewer is a scoring surface, so the slice moves a name and never
// a gate. Asserted from the source text, the way notice-n7.test.js does:
//
//   1. THE SEAL PIN. Measured on origin/main (a75f6edae) before the first edit.
//   2. RETIRED. The eight old part names are gone, comments too.
//   3. THE ROOT. .pitchernotice and its modifiers were N8c's; N8c renamed them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'src')
const src = (rel) => readFileSync(join(SRC, rel), 'utf8')

function files(dir, ext, prefix = '') {
  return readdirSync(dir).flatMap((f) => {
    const abs = join(dir, f)
    if (statSync(abs).isDirectory()) return files(abs, ext, `${prefix}${f}/`)
    return ext.some((e) => f.endsWith(e)) ? [`${prefix}${f}`] : []
  })
}

// ---- 2. retired ----

// Strict, comments too: a comment that names a retired class sends the next
// reader to a rule that does not exist. docs/adr and docs/design-system-naming.md
// keep the old name, since the ledger records it. The next character may not be
// a word character, so `__code` cannot hide inside a longer name.
const PARTS = ['code', 'code--alert', 'label', 'teammark', 'spacer', 'mvcount', 'eventtext', 'pitchno']
// ADR-0113: the mound visit's label is its name tab (.card__name), so .change__label is gone;
// the old pitchernotice__label name stays retired.
// No event bar is drawn any more, so .change has none of these parts either. Their old
// pitchernotice__ names stay retired.
const RETIRED_N8B = new RegExp(`pitchernotice__(${PARTS.join('|')})(?![A-Za-z0-9_])`)

test('N8b: the eight event-bar parts are gone from src, e2e and scripts, comments too', () => {
  const inSrc = files(SRC, ['.css', '.jsx', '.js', '.md']).filter((rel) => RETIRED_N8B.test(src(rel)))
  const inE2e = files(join(ROOT, 'e2e'), ['.js', '.mjs']).filter((rel) => RETIRED_N8B.test(readFileSync(join(ROOT, 'e2e', rel), 'utf8')))
  const inScripts = files(join(ROOT, 'scripts'), ['.js', '.mjs']).filter((rel) => RETIRED_N8B.test(readFileSync(join(ROOT, 'scripts', rel), 'utf8')))
  assert.deepEqual([...inSrc, ...inE2e, ...inScripts], [])
})

// ---- 3. the root (renamed by N8c) ----

test('N8b: the root and its modifiers took the .change name in N8c', () => {
  const css = src('styles/12-sealbox.css')
  assert.match(css, /^\.change--framed \{/m)
})
