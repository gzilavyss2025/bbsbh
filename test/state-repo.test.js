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
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: { ...process.env, ...id }, encoding: 'utf8', stdio: 'pipe' })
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
    const run = (cmd) =>
      execFileSync('node', ['scripts/repo/state.mjs', cmd], { cwd: root, env: { ...process.env, ...id, STATE_REPO_URL: bare }, encoding: 'utf8', stdio: 'pipe' })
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

test('push keeps a research folder that is missing locally, and still sends a real delete', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  for (const d of ['level-benchmarks', 'prospect-traits']) rmSync(join(c.root, '.scratch', d), { recursive: true })
  rmSync(join(c.root, '.scratch/prospect-value/panel.json'))
  put(c.root, '.scratch/team-success/new.json', 'n')
  rmSync(join(c.root, '.scratch/team-success/t.json'))
  c.run('push')
  const want = { ...SEED, 'scratch/team-success/new.json': 'n' }
  delete want['scratch/team-success/t.json']
  assert.deepEqual(remote(), want)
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
  assert.match(c.run('push'), /replac[^]*season-checkpoints\/2026\.json/)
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

test('a scan file: pull refreshes it, and neither side drops one the other lacks', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  put(c.root, 'scripts/data/wild-rides-scan.json', 'stale')
  put(c.root, 'scripts/data/new-scan.json', 'n1')
  c.run('pull')
  assert.equal(c.read('scripts/data/wild-rides-scan.json'), 'w1')
  assert.equal(c.read('scripts/data/new-scan.json'), 'n1')
  rmSync(join(c.root, 'scripts/data/wild-rides-scan.json'))
  c.run('push')
  assert.deepEqual(remote(), { ...SEED, 'new-scan.json': 'n1' })
})

test('scan files alone do not pass for dumps: push still refuses', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  for (const f of ['a.sql', 'b.sql', 'callouts-archive']) rmSync(join(c.root, 'scripts/data', f), { recursive: true })
  assert.throws(() => c.run('push'), /refusing to push/)
  assert.deepEqual(remote(), SEED)
})

test('push refuses when scripts/data/ holds no dumps', () => {
  const { checkout, remote } = setup()
  const c = checkout('c')
  c.run('pull')
  rmSync(join(c.root, 'scripts/data'), { recursive: true })
  assert.throws(() => c.run('push'), /refusing to push/)
  assert.deepEqual(remote(), SEED)
  assert.ok(existsSync(join(c.root, '.state')))
})
