// readScan (scripts/lib/io.js): a nightly scan file lives in the bbsbh-state repo (ADR-0128).
// Without it a generator would read every game again and publish from a partial store, so a
// missing file always stops the run, a rescan included.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readScan } from '../scripts/lib/io.js'

const dir = mkdtempSync(join(tmpdir(), 'read-scan-'))

test('a missing scan file stops the run and names state:pull, with no flag to pass over it', async () => {
  for (const flag of [undefined, false, true]) {
    await assert.rejects(readScan(join(dir, 'none-scan.json'), flag), /none-scan\.json is missing.*state:pull/)
  }
})

test('a scan file on disk is read, an empty new store included', async () => {
  const path = join(dir, 'here-scan.json')
  for (const store of [{ 2026: { games: { 1: [2] } } }, {}]) {
    writeFileSync(path, JSON.stringify(store))
    assert.deepEqual(await readScan(path), store)
  }
})
