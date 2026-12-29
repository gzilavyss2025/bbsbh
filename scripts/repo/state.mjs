// Generator working state lives in a separate private repo (#2886):
// gzilavyss2025/bbsbh-state holds scripts/data/*.sql, the nightly's *-scan.json files,
// scripts/data/callouts-archive/ and scripts/data/season-checkpoints/ at the same relative
// paths. The app never reads them. Keeping them out of this repo spares every clone ~215 MB.
//
//   node scripts/repo/state.mjs pull   clone or update .state/, then bring its files in here
//   node scripts/repo/state.mjs push   send the state files changed here, commit, push
//
// ONE RULE for both: .state/ holds each file as this checkout last synced it (its base).
//   - A local file equal to its base is an old copy: pull takes the newer one, deletes included.
//   - A local file that differs was edited here: pull keeps it and names it; push sends it.
//   - push never deletes. To remove a file for good, delete it in the state repo.
//
// `npm run state:pull` before running a generator by hand or `npm run test:state`.
// The nightly checks .state/ out with GH_BOT_TOKEN, pulls, and pushes before it
// commits here, so this repo never points at state the state repo doesn't have.
//
// scratch/ there holds three research folders (#3119) and six research panels that were
// tracked at .scratch/. .gitignore lists everything isState() matches; keep them together.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const dataDir = join(root, 'scripts', 'data')
const scratchDir = join(root, '.scratch')
const stateDir = join(root, '.state')
const url = process.env.STATE_REPO_URL ?? 'https://github.com/gzilavyss2025/bbsbh-state'

// The big .scratch research folders (#3119).
const SCRATCH = ['level-benchmarks', 'team-success', 'prospect-traits']
// Single large panels. The scripts, findings and notes beside them stay in this repo.
const SCRATCH_FILES = [
  'contracts/arbitration-warp-panel.json',
  'contracts-extensions/extension-outcomes.json',
  'prospect-value/panel.json',
  'service-clock/debuts.json',
  'service-clock/panel.json',
  'service-clock-pedigree/panel.json',
]
// By path in the state repo: a top-level dump or scan file, the call-out archive, the raw season
// checkpoints, or the research files above.
const isState = (rel) =>
  /^[^/]+(\.sql|-scan\.json)$|^(callouts-archive|season-checkpoints)\//.test(rel) ||
  SCRATCH.some((d) => rel.startsWith(`scratch/${d}/`)) ||
  SCRATCH_FILES.some((f) => rel === `scratch/${f}`)
const localPath = (rel) => (rel.startsWith('scratch/') ? join(scratchDir, rel.slice('scratch/'.length)) : join(dataDir, rel))

// A file over GitHub's 50 MB warning line stays local: the rebuildable caches
// (txn-cache.json, october-texture*.json) are 50-70 MB, and one over 100 MB
// would make the push, and so the nightly, fail.
const MAX_BYTES = 50 * 1024 * 1024

const git = (...args) => execFileSync('git', ['-C', stateDir, ...args], { stdio: 'inherit' })

function list(dir, prefix = '') {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '.git') return []
    const rel = prefix + e.name
    return e.isDirectory() ? list(join(dir, e.name), `${rel}/`) : [rel]
  })
}
const hash = (path) => (existsSync(path) ? createHash('sha1').update(readFileSync(path)).digest('hex') : undefined)
// { state path -> hash } of the state files in .state/. Hashed off the disk, not git's
// index, so a checkout that converts line endings still compares like with like.
const stateHashes = () => new Map(list(stateDir).filter(isState).map((rel) => [rel, hash(join(stateDir, rel))]))
const localFiles = () => [...list(dataDir), ...list(scratchDir, 'scratch/')].filter(isState)

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true })
  cpSync(from, to)
}
const names = (rels) => rels.slice(0, 40).map((rel) => `\n  ${rel}`).join('') + (rels.length > 40 ? `\n  and ${rels.length - 40} more` : '')

// Update .state/ and bring its files in. Returns the files changed both here and there.
function pull() {
  const base = stateHashes()
  if (existsSync(join(stateDir, '.git'))) git('pull', '--ff-only', '--quiet')
  else execFileSync('git', ['clone', '--depth', '1', '--quiet', url, stateDir], { stdio: 'inherit' })
  const now = stateHashes()
  const kept = []
  let taken = 0
  for (const rel of new Set([...base.keys(), ...now.keys()])) {
    const here = hash(localPath(rel))
    if (here === now.get(rel)) continue
    if (here !== undefined && here !== base.get(rel)) {
      kept.push(rel)
      continue
    }
    if (now.has(rel)) copy(join(stateDir, rel), localPath(rel))
    else rmSync(localPath(rel))
    taken++
  }
  console.log(`state: ${now.size} files in the state repo, ${taken} updated here`)
  if (kept.length) console.log(`state: kept ${kept.length} files edited here (delete one to take the state repo's):${names(kept)}`)
  return kept.filter((rel) => now.get(rel) !== base.get(rel))
}

function push() {
  for (let i = 1; ; i++) {
    const base = stateHashes()
    const edited = localFiles().filter((rel) => hash(localPath(rel)) !== base.get(rel))
    const big = edited.filter((rel) => statSync(localPath(rel)).size > MAX_BYTES)
    const send = edited.filter((rel) => !big.includes(rel))
    if (big.length) console.log(`state: left ${big.length} files over 50 MB local:${names(big)}`)
    if (!send.length) return console.log('state: no changes')
    const start = execFileSync('git', ['-C', stateDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    for (const rel of send) copy(localPath(rel), join(stateDir, rel))
    git('add', '-A')
    git('commit', '--quiet', '-m', `Update generator state${process.env.GITHUB_RUN_ID ? ` (run ${process.env.GITHUB_RUN_ID})` : ''}`)
    try {
      git('push', '--quiet')
      return console.log(`state: sent ${send.length} files:${names(send)}`)
    } catch (err) {
      // Another run pushed first: undo the commit, take its files, and try again.
      git('reset', '--hard', '--quiet', start)
      if (i === 3) throw err
      const both = pull().filter((rel) => send.includes(rel))
      if (both.length) throw new Error(`changed here and in the state repo, so nothing was sent. Delete the local copy and pull to take the state repo's, or push again to replace it:${names(both)}`)
    }
  }
}

const cmd = process.argv[2]
if (cmd === 'pull') pull()
else if (cmd === 'push') {
  if (!existsSync(join(stateDir, '.git'))) throw new Error('no .state/ checkout: run `node scripts/repo/state.mjs pull` first')
  push()
} else {
  console.error('usage: node scripts/repo/state.mjs pull|push')
  process.exit(1)
}
