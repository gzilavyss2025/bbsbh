// scripts/repo/state.mjs (ADR-0128) against a throwaway bare repo: push must never lose data
// in the state repo. The script finds the repo from its own location, so each case copies it
// into a scratch tree. The real bbsbh-state is never touched (STATE_REPO_URL).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

const SCRIPT = new URL('../scripts/repo/state.mjs', import.meta.url)
const id = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: { ...process.env, ...id }, encoding: 'utf8', stdio: 'pipe', maxBuffer: 1 << 28 })
const put = (root, rel, text) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}

const SEED = {
  'a.sql': 'a1', 'b.sql': 'b1', 'wild-rides-scan.json': 'w1', 'callouts-archive/x.json': 'x1',
  'season-checkpoints/2025.json': 'c25', 'season-checkpoints/2026.json': 'c26',
  'scratch/level-benchmarks/raw.json': 'lb', 'scratch/team-success/t.json': 'ts', 'scratch/prospect-traits/p.json': 'pt',
  'scratch/service-clock/panel.json': 'sc', 'scratch/prospect-value/panel.json': 'pv',
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'state-repo-'))
  const bare = join(dir, 'state.git')
  git(dir, 'init', '-q', '--bare', '-b', 'main', bare)
  const seed = join(dir, 'seed')
  git(dir, 'clone', '-q', bare, seed)
  for (const [rel, text] of Object.entries(SEED)) put(seed, rel, text)
  const publish = () => {
    git(seed, 'add', '-A')
    git(seed, 'commit', '-q', '-m', 'x')
    git(seed, 'push', '-q', 'origin', 'HEAD:main')
  }
  publish()
  const checkout = (name) => {
    const root = join(dir, name)
    mkdirSync(join(root, 'scripts', 'repo'), { recursive: true })
    mkdirSync(join(root, 'scripts', 'data'))
    cpSync(SCRIPT, join(root, 'scripts', 'repo', 'state.mjs'))
    const run = (cmd, env = {}) =>
      execFileSync('node', ['scripts/repo/state.mjs', cmd], { cwd: root, env: { ...process.env, ...id, STATE_REPO_URL: bare, ...env }, encoding: 'utf8', stdio: 'pipe' })
    return { root, run, read: (rel) => readFileSync(join(root, rel), 'utf8') }
  }
  const remote = () => Object.fromEntries(git(dir, '--git-dir', bare, 'ls-tree', '-r', '--name-only', 'main').trim().split('\n').map((f) => [f, git(dir, '--git-dir', bare, 'show', `main:${f}`)]))
  return { checkout, remote, seed, publish }
}

test('pull fills an empty checkout, and a push with no change changes nothing', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  assert.equal(c.read('scripts/data/season-checkpoints/2026.json'), 'c26')
  assert.equal(c.read('.scratch/service-clock/panel.json'), 'sc')
  assert.equal(c.read('.scratch/team-success/t.json'), 'ts')
  assert.match(c.run('push'), /no changes/)
  assert.deepEqual(remote(), SEED)
})

test('push keeps season checkpoints that are missing locally', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  rmSync(join(c.root, 'scripts/data/season-checkpoints'), { recursive: true })
  put(c.root, 'scripts/data/a.sql', 'a2')
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'a.sql': 'a2' })
})

test('push keeps research files that are missing locally, and sends the new ones', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  for (const d of ['level-benchmarks', 'prospect-traits', 'team-success/t.json', 'prospect-value/panel.json']) rmSync(join(c.root, '.scratch', d), { recursive: true })
  put(c.root, '.scratch/team-success/new.json', 'n')
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'scratch/team-success/new.json': 'n' })
})

test('pull keeps unpushed season checkpoints and names the ones that differ', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  put(c.root, 'scripts/data/season-checkpoints/2027.json', 'c27')
  put(c.root, 'scripts/data/season-checkpoints/2026.json', 'c26-new')
  assert.match(c.run('pull'), /season-checkpoints\/2026\.json/)
  assert.equal(c.read('scripts/data/season-checkpoints/2027.json'), 'c27')
  assert.equal(c.read('scripts/data/season-checkpoints/2026.json'), 'c26-new')
  assert.match(c.run('push'), /sent[^]*season-checkpoints\/2026\.json/)
  assert.equal(remote()['season-checkpoints/2027.json'], 'c27')
})

test('after a rejected push the newer files come back, so a second push does not undo them', () => {
  const { checkout, remote, seed, publish } = setup()
  const c = checkout('c')
  c.run('pull')
  put(seed, 'b.sql', 'b2') // the nightly, in the meantime
  put(seed, 'scratch/service-clock/panel.json', 'sc2')
  publish()
  put(c.root, 'scripts/data/season-checkpoints/2027.json', 'c27')
  c.run('push')
  assert.equal(c.read('scripts/data/b.sql'), 'b2')
  assert.equal(c.read('.scratch/service-clock/panel.json'), 'sc2')
  put(c.root, 'scripts/data/a.sql', 'a2')
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'a.sql': 'a2', 'b.sql': 'b2', 'scratch/service-clock/panel.json': 'sc2', 'season-checkpoints/2027.json': 'c27' })
})

test('pull takes a newer file over an old copy that was not edited here, deletes included', () => {
  const { checkout, remote, seed, publish } = setup()
  const c = checkout('c')
  c.run('pull')
  put(seed, 'scratch/service-clock/panel.json', 'sc2')
  put(seed, 'season-checkpoints/2026.json', 'c26-2')
  rmSync(join(seed, 'callouts-archive/x.json'))
  publish()
  assert.doesNotMatch(c.run('pull'), /kept/)
  assert.equal(c.read('.scratch/service-clock/panel.json'), 'sc2')
  assert.equal(existsSync(join(c.root, 'scripts/data/callouts-archive/x.json')), false)
  put(c.root, 'scripts/data/a.sql', 'a2')
  c.run('push')
  const want = { ...SEED, 'a.sql': 'a2', 'scratch/service-clock/panel.json': 'sc2', 'season-checkpoints/2026.json': 'c26-2' }
  delete want['callouts-archive/x.json']
  assert.deepEqual(remote(), want)
})

test('a file another run deleted does not come back after a rejected push', () => {
  const { checkout, remote, seed, publish } = setup()
  const c = checkout('c')
  c.run('pull')
  rmSync(join(seed, 'scratch/team-success/t.json'))
  publish()
  put(c.root, 'scripts/data/a.sql', 'a2')
  c.run('push')
  put(c.root, 'scripts/data/a.sql', 'a3')
  c.run('push')
  const want = { ...SEED, 'a.sql': 'a3' }
  delete want['scratch/team-success/t.json']
  assert.deepEqual(remote(), want)
})

test('a local file over 50 MB is never sent and never overwritten', () => {
  const { checkout, remote, seed, publish } = setup()
  const c = checkout('c')
  c.run('pull')
  const big = 'x'.repeat(50 * 1024 * 1024 + 1)
  put(c.root, '.scratch/team-success/t.json', big)
  put(seed, 'scratch/team-success/t.json', 'ts2')
  publish()
  put(c.root, 'scripts/data/a.sql', 'a2')
  assert.match(c.run('push'), /50 MB/)
  assert.equal(c.read('.scratch/team-success/t.json').length, big.length)
  assert.deepEqual(remote(), { ...SEED, 'a.sql': 'a2', 'scratch/team-success/t.json': 'ts2' })
})

test('a file edited here and by another run stops the push, and both copies survive', () => {
  const { checkout, remote, seed, publish } = setup()
  const c = checkout('c')
  c.run('pull')
  put(seed, 'a.sql', 'theirs')
  publish()
  put(c.root, 'scripts/data/a.sql', 'mine')
  assert.throws(() => c.run('push'), /a\.sql/)
  assert.equal(c.read('scripts/data/a.sql'), 'mine')
  assert.equal(remote()['a.sql'], 'theirs')
  assert.equal(git(join(c.root, '.state'), 'status', '--porcelain'), '')
})

test('push from a checkout with no state files changes nothing', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  rmSync(join(c.root, 'scripts/data'), { recursive: true })
  rmSync(join(c.root, '.scratch'), { recursive: true })
  assert.match(c.run('push'), /no changes/)
  assert.deepEqual(remote(), SEED)
})

test('a scan file follows the same rule: refreshed, kept when edited here, never dropped', () => {
  const { checkout, remote, seed, publish } = setup()
  const c = checkout('c')
  c.run('pull')
  put(seed, 'wild-rides-scan.json', 'w2')
  publish()
  c.run('pull')
  assert.equal(c.read('scripts/data/wild-rides-scan.json'), 'w2')
  put(c.root, 'scripts/data/wild-rides-scan.json', 'backfill')
  assert.match(c.run('pull'), /kept[^]*wild-rides-scan\.json/)
  assert.equal(c.read('scripts/data/wild-rides-scan.json'), 'backfill')
  rmSync(join(c.root, 'scripts/data/wild-rides-scan.json'))
  put(c.root, 'scripts/data/new-scan.json', 'n1')
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'wild-rides-scan.json': 'w2', 'new-scan.json': 'n1' })
})

test('a commit that fails does not hide the edits: the next push sends them', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  put(c.root, 'scripts/data/a.sql', 'a2')
  assert.throws(() => c.run('push', { GIT_AUTHOR_NAME: '', GIT_AUTHOR_EMAIL: '' }))
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'a.sql': 'a2' })
})

test('a push stopped halfway does not hide the edits from a pull and a push', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  put(c.root, 'scripts/data/a.sql', 'a2')
  put(c.root, '.state/a.sql', 'a2') // copied, never committed
  c.run('pull')
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'a.sql': 'a2' })
})

test('a push stopped between its commit and git push is finished by the next push', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  put(c.root, 'scripts/data/a.sql', 'a2')
  put(c.root, '.state/a.sql', 'a2')
  git(join(c.root, '.state'), 'commit', '-q', '-a', '-m', 'x')
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'a.sql': 'a2' })
  assert.match(c.run('push'), /no changes/)
})

test('the same stopped push recovers when another run has pushed since', () => {
  const { checkout, remote, seed, publish } = setup()
  const c = checkout('c')
  c.run('pull')
  put(c.root, 'scripts/data/a.sql', 'a2')
  put(c.root, '.state/a.sql', 'a2')
  git(join(c.root, '.state'), 'commit', '-q', '-a', '-m', 'x')
  put(seed, 'b.sql', 'b2')
  publish()
  c.run('pull')
  c.run('push')
  assert.equal(c.read('scripts/data/b.sql'), 'b2')
  assert.deepEqual(remote(), { ...SEED, 'a.sql': 'a2', 'b.sql': 'b2' })
})

test('a pull stopped before its copies does not turn old copies into edits', () => {
  const { checkout, remote, seed, publish } = setup()
  const c = checkout('c')
  c.run('pull')
  put(seed, 'b.sql', 'b2')
  publish()
  git(join(c.root, '.state'), 'pull', '-q')
  assert.doesNotMatch(c.run('pull'), /kept/)
  assert.equal(c.read('scripts/data/b.sql'), 'b2')
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'b.sql': 'b2' })
})

test('a dump over 50 MB is sent: only research files may stay local', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  put(c.root, 'scripts/data/big.sql', 'x'.repeat(50 * 1024 * 1024 + 1))
  assert.doesNotMatch(c.run('push'), /over 50 MB/)
  assert.ok('big.sql' in remote())
})
