// Generator working state lives in a separate private repo (#2886):
// gzilavyss2025/bbsbh-state holds scripts/data/*.sql, the nightly's *-scan.json files,
// scripts/data/callouts-archive/ and scripts/data/season-checkpoints/ at the same relative
// paths. The app never reads them. Keeping them out of this repo spares every clone ~215 MB.
//
//   node scripts/repo/state.mjs pull   clone or update .state/, then copy it into scripts/data/
//   node scripts/repo/state.mjs push   copy scripts/data/'s state files into .state/, commit, push
//
// `npm run state:pull` before running a generator by hand or `npm run test:state`.
// The nightly checks .state/ out with GH_BOT_TOKEN, pulls, and pushes before it
// commits here, so this repo never points at state the state repo doesn't have.
// .gitignore lists the same patterns as isState() and isScan() below; keep them together.
//
// It also holds three research folders (#3119) and six research panels that were
// tracked at .scratch/, under scratch/ there. For these and season-checkpoints/, pull fills in what is
// missing and never deletes or overwrites local work; push sends local edits up. .gitignore lists
// SCRATCH and SCRATCH_FILES too; keep them together.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const dataDir = join(root, 'scripts', 'data')
const stateDir = join(root, '.state')
const url = process.env.STATE_REPO_URL ?? 'https://github.com/gzilavyss2025/bbsbh-state'

// A top-level dump, or anything in the call-out archive. pull and push MIRROR these: the
// other side ends up with exactly the same files.
const isState = (rel) => (!rel.includes('/') && rel.endsWith('.sql')) || rel.startsWith('callouts-archive/')

// A nightly scan file (scripts/lib/io.js readScan). pull and push copy these over, but neither
// deletes one: a missing scan file means it was not pulled, or not yet pushed.
const isScan = (rel) => !rel.includes('/') && rel.endsWith('-scan.json')

// Everything else is KEPT: pull copies only what is missing here, so unpushed hand-run work
// survives, and push never removes a file because this checkout lacks it.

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
// The raw hand-run store under scripts/data/.
const CHECKPOINTS = 'season-checkpoints'
const scratchDir = join(root, '.scratch')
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

// Make `to` hold exactly the mirrored files of `from`, and copy the scan files over.
// Returns the number of mirrored files, so scan files alone never pass for the dumps.
function mirror(from, to) {
  const all = list(from)
  const want = new Set(all.filter(isState))
  for (const rel of list(to).filter(isState)) if (!want.has(rel)) rmSync(join(to, rel))
  for (const rel of [...want, ...all.filter(isScan)]) {
    mkdirSync(dirname(join(to, rel)), { recursive: true })
    cpSync(join(from, rel), join(to, rel))
  }
  return want.size
}

// Kept files go by their path in the state repo: scratch/<...> or season-checkpoints/<...>.
const localPath = (rel) => (rel.startsWith('scratch/') ? join(scratchDir, rel.slice('scratch/'.length)) : join(dataDir, rel))
const stateKept = () => [
  ...SCRATCH.flatMap((d) => list(join(stateDir, 'scratch', d), `scratch/${d}/`)),
  ...SCRATCH_FILES.map((f) => `scratch/${f}`).filter((rel) => existsSync(join(stateDir, rel))),
  ...list(join(stateDir, CHECKPOINTS), `${CHECKPOINTS}/`),
]
const localKept = () => [
  ...SCRATCH.flatMap((d) => list(join(scratchDir, d), `scratch/${d}/`)),
  ...SCRATCH_FILES.map((f) => `scratch/${f}`).filter((rel) => existsSync(localPath(rel))),
  ...list(join(dataDir, CHECKPOINTS), `${CHECKPOINTS}/`),
]

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true })
  cpSync(from, to)
}

// Copy only what is missing locally: a session's unpushed work must survive a second
// pull. A local copy that differs is kept and named.
function pullKept() {
  let copied = 0
  const differ = []
  for (const rel of stateKept()) {
    const from = join(stateDir, rel)
    const to = localPath(rel)
    if (!existsSync(to)) {
      copy(from, to)
      copied++
    } else if (!readFileSync(to).equals(readFileSync(from))) differ.push(rel)
  }
  console.log(`state: ${copied} research and checkpoint files copied in`)
  if (differ.length) console.log(`state: kept ${differ.length} local files that differ (delete one to take the state repo's):\n  ${differ.join('\n  ')}`)
}

// Send the local files, less any over MAX_BYTES. A file leaves the state repo only when it is
// gone from a SCRATCH folder that is here: a checkout without the folder never had it, and a
// named panel or a season's checkpoints are never removed. A file that replaces a different
// one is named, because the local copy can be older than the state repo's.
function pushKept() {
  const local = localKept()
  const big = local.filter((rel) => statSync(localPath(rel)).size > MAX_BYTES)
  const want = new Set(local.filter((rel) => !big.includes(rel)))
  for (const d of SCRATCH) {
    if (list(join(scratchDir, d)).length === 0) continue
    for (const rel of list(join(stateDir, 'scratch', d), `scratch/${d}/`)) if (!want.has(rel)) rmSync(join(stateDir, rel))
  }
  const replaced = []
  for (const rel of want) {
    const to = join(stateDir, rel)
    if (existsSync(to) && !readFileSync(to).equals(readFileSync(localPath(rel)))) replaced.push(rel)
    copy(localPath(rel), to)
  }
  if (replaced.length) console.log(`state: replacing ${replaced.length} files in the state repo with the local copy:\n  ${replaced.join('\n  ')}`)
  if (big.length) console.log(`state: left ${big.length} files over 50 MB local: ${big.join(', ')}`)
}

// After a rebase .state holds another run's newer files. Bring those back here, or the next
// push from this checkout would send the old copies over them.
function takeUpstream(before) {
  const changed = execFileSync('git', ['-C', stateDir, 'diff', '--name-only', '--no-renames', '-z', before, 'HEAD'], { encoding: 'utf8' })
  for (const rel of changed.split('\0').filter(Boolean)) {
    const kept = rel.startsWith('scratch/') || rel.startsWith(`${CHECKPOINTS}/`)
    if (!kept && !isState(rel) && !isScan(rel)) continue
    if (existsSync(join(stateDir, rel))) copy(join(stateDir, rel), localPath(rel))
    else if (isState(rel)) rmSync(localPath(rel), { force: true })
  }
}

const cmd = process.argv[2]
if (cmd === 'pull') {
  if (existsSync(join(stateDir, '.git'))) git('pull', '--ff-only', '--quiet')
  else execFileSync('git', ['clone', '--depth', '1', '--quiet', url, stateDir], { stdio: 'inherit' })
  console.log(`state: ${mirror(stateDir, dataDir)} files copied into scripts/data/`)
  pullKept()
} else if (cmd === 'push') {
  if (!existsSync(join(stateDir, '.git'))) throw new Error('no .state/ checkout: run `node scripts/repo/state.mjs pull` first')
  const n = mirror(dataDir, stateDir)
  if (n === 0) throw new Error('scripts/data/ holds no state files: refusing to push an empty state repo')
  pushKept()
  git('add', '-A')
  try {
    execFileSync('git', ['-C', stateDir, 'diff', '--cached', '--quiet'])
    console.log('state: no changes')
  } catch {
    git('commit', '--quiet', '-m', `Update generator state${process.env.GITHUB_RUN_ID ? ` (run ${process.env.GITHUB_RUN_ID})` : ''}`)
    // A rejected push is another run in flight: rebase, take its files, and retry.
    for (let i = 1; ; i++) {
      try {
        git('push', '--quiet')
        break
      } catch (err) {
        if (i === 3) throw err
        const before = execFileSync('git', ['-C', stateDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
        git('pull', '--rebase', '--quiet')
        takeUpstream(before)
      }
    }
  }
} else {
  console.error('usage: node scripts/repo/state.mjs pull|push')
  process.exit(1)
}
