// The rookie master is build-only, but the files cut from it are the app's: src/api/prospects/rookies.js
// fetches /data/rookies/. A generator that hands writeRookieShards the master's own folder leaves the
// app's copy frozen, with a green run. Both generators fetch at import, so this runs their call alone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const scripts = join(import.meta.dirname, '..', 'scripts')

for (const file of ['gen-rookies.mjs', 'gen-rookies-backfill.mjs']) {
  test(`${file} writes the shards to public/data`, () => {
    const src = readFileSync(join(scripts, file), 'utf8')
    const paths = [...src.matchAll(/^const (?:out|publicData) = .*$/gm)].map((m) => m[0]).join('\n')
    const arg = src.match(/writeRookieShards\((.+), existing\)/)[1]
    const dir = new Function('here', 'join', 'dirname', `${paths}\nreturn ${arg}`)(scripts, join, dirname)
    assert.equal(dir, join(scripts, '..', 'public', 'data'))
  })
}
