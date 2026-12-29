# Generator state lives in a separate repo

**Status:** Accepted (Gary, 2026-11-04)
**Date:** 2026-11-04
**Issue:** #2886

## Context

`scripts/data/` had grown to 236 MB. Most of it was the SQLite text dumps (`*.sql`, 160 MB)
and `callouts-archive/` (56 MB). The app never reads them; only the generators do. Every clone,
including every cloud session, downloaded all of it.

History growth was not the problem. The dumps are text, so git stores each nightly change as a
small delta, and a frozen season dump (ADR-0086) never changes again. The cost was the checkout.

## Decision

The dumps and the call-out archive move to the private repo `gzilavyss2025/bbsbh-state`, at the
same paths they had under `scripts/data/`. `.gitignore` here lists them, and `isState()` in
`scripts/repo/state.mjs` uses the same two patterns.

- **The nightly** checks the state repo out into `.state/` with `GH_BOT_TOKEN` and runs
  `state.mjs pull`. At the end it runs `state.mjs push` before it commits here, so `main`
  never holds output built from state the state repo does not have.
- **A session** that runs a generator by hand, or `npm run test:state`, runs
  `npm run state:pull` first.
- **Tests on the real dumps** moved, unchanged, to `test-state/`. `npm test` needs no state.
  CI runs `test:state` after it pulls the state repo.
- **The rest stays here:** the hand-kept inputs (`contracts/`, `from/`) and the small scan
  caches. The heartbeat also stays, because `data-freshness-check.yml` reads its commits here.

## Rejected

- **An Actions cache or a workflow artifact.** Entries are evicted or expire, and a lost frozen
  season can't be rebuilt cheaply.
- **Vercel Blob.** It needs another token and keeps no history. Git history is how you recover a
  lost season (#2778).
- **Rewriting this repo's history** to reclaim the space already used. It is destructive and
  forces a re-clone everywhere, and it does nothing for the checkout size.

## Addendum: three `.scratch/` research folders (2026-11-16, #3119)

`.scratch/level-benchmarks/`, `team-success/` and `prospect-traits/` (about 104 MB, 139 files)
moved to `bbsbh-state` under `scratch/`. `state.mjs` pulls them back to the same `.scratch/`
paths, so the docs, hooks and code that cite them need no change once you run
`npm run state:pull`. Pull only fills in missing files, so it never deletes or overwrites
local research. Push sends local edits up. It leaves any file over 50 MB local (the rebuildable
caches), and it skips the folders entirely when they are not on disk. A PR does not carry edits
there; `state.mjs push` does. The two tests that
read them moved, unchanged, to `test-state/`. The smaller `.scratch/` notes stay here. Git
history still holds the old copies; this change shrinks the checkout, as before.

## Addendum: research panels and season checkpoints (2026-12-29)

Six single research panels under `.scratch/` (15.1 MB, `SCRATCH_FILES` in `state.mjs`) and the
raw `scripts/data/season-checkpoints/` files (4.5 MB) moved to `bbsbh-state` too. Only research
scripts and one hand-run generator read them. The scripts, findings and notes beside the panels
stay here.

**One rule replaced the mirror** for every state file, the dumps included. A record in
`.state/.git/` holds each file's hash as this checkout last synced it, written only when a pull or
push has finished. A local file equal to that is an old copy, so `pull` takes
the newer one, deletes included. A local file that differs was edited here, so `pull` keeps and
names it, and `push` sends it. `push` never deletes. No generator deletes a dump.
`gen-callouts.mjs` replaces an archived date's folder when it re-runs that date, so a file the new
folder lacks stays in the state repo. To remove one for good, run `git -C .state rm <file>`,
commit and push there, then pull here. A dump of any size is sent, or the push fails; only
research files over 50 MB stay local. A file changed both here and by another run stops the push. The mirror could not tell an old copy
from an edit, so a push from a stale or partial checkout could drop or revert files.
`test/state-repo.test.js` pins this against a throwaway repo.

Two files stay here on purpose, because `npm test` compares each with files in this repo, and
a split would let one side move without the other: `scripts/data/contracts/identity/` (against
the contract CSVs) and `scripts/data/from/players.json` (against `public/data/from/`).

## Addendum: the nightly's scan files (2026-12-29)

The five `scripts/data/*-scan.json` stores (3.9 MB) moved too. Each lists the games or players
its generator has already read. The nightly pulls before the generators run and pushes after, so
its order does not change. A missing scan file now stops the generator, a rescan included
(`readScan` in `scripts/lib/io.js`): before, it read as "nothing scanned yet", which for outfield outs means
about 14,600 calls. A new scan file must be pushed to `bbsbh-state` before its first nightly run.
The other small caches in `scripts/data/` stay here.
