// readScan (scripts/lib/io.js): a nightly scan file lives in the bbsbh-state repo (ADR-0128).
// Without it a generator would read every game again and publish from a partial store, so a
// missing file stops the run unless a rescan was asked for.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readScan } from '../scripts/lib/io.js'

const dir = mkdtempSync(join(tmpdir(), 'read-scan-'))

test('a missing scan file stops the run and names state:pull', async () => {
  await assert.rejects(readScan(join(dir, 'none-scan.json'), false), /none-scan\.json is missing.*state:pull/)
})

test('a missing scan file is an empty store when a rescan was asked for', async () => {
  assert.deepEqual(await readScan(join(dir, 'none-scan.json'), true), {})
})

test('a scan file on disk is read, rescan or not', async () => {
  const path = join(dir, 'here-scan.json')
  writeFileSync(path, '{"2026":{"games":{"1":[2]}}}')
  for (const rescan of [false, true]) assert.deepEqual(await readScan(path, rescan), { 2026: { games: { 1: [2] } } })
})
