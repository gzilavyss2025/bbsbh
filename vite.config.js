import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { execSync } from 'node:child_process'
import {
  DEV_DATA_MAX_BODY_BYTES,
  devDataStore,
  resolveStoreFile,
  serializeStore,
} from './scripts/lib/dev-data-stores.mjs'
import {
  DEV_LOGO_COPY_ROUTE,
  DEV_LOGO_MAX_BODY_BYTES,
  DEV_LOGO_ROUTE,
  copyLogoUpload,
  fillWpaArt,
  saveLogoUpload,
} from './scripts/lib/dev-logo-upload.mjs'
import {
  DEV_CUSTOM_MARK_ASSIGN_ROUTE,
  DEV_CUSTOM_MARK_MAX_BODY_BYTES,
  DEV_CUSTOM_MARK_ROUTE,
  assignCustomMark,
  saveCustomMark,
} from './scripts/lib/dev-custom-marks.mjs'
import { writeMonoLogo } from './scripts/lib/mono-logo-art.mjs'
import {
  DEV_ERA_ART_MAX_BODY_BYTES,
  DEV_ERA_ART_ROUTE,
  DEV_ERA_ROUTE,
  deleteEra,
  saveEra,
  saveEraArt,
} from './scripts/lib/eras/dev-season-marks.mjs'
import { describeLogoCaveat } from './src/lib/logo/logoArt.js'

// Dev-only save endpoint for the curation surfaces — the Team Identity Lab
// (/identity-lab) and the Uniform Names page — writing straight back to the
// committed store each one edits. Every other page reads statsapi.mlb.com or a
// committed JSON file directly rather than writing back to disk, so this is
// the one place that does, and it's scoped as narrowly as possible.
// `configureServer` only runs under `vite dev` (never
// `vite build`/`vite preview`, and never bundled into the client), so it is
// absent from the deployed app entirely — one of the four independent isolation
// layers ADR-0029 records.
//
// A request POSTs the WHOLE store (every page sends its full up-to-date object,
// not a single-row patch) to /__dev/{key}, where `key` must be an own property
// of the DEV_DATA_STORES allowlist — the security boundary. The request never
// supplies a path, only a key; the destination comes from the allowlist's own
// literal. The file it writes is the same one the app imports/fetches back, so
// a save takes effect immediately, no restart needed.
//
// One route on the same mount takes bytes instead of JSON: /__dev/team-logo,
// which writes a curated club mark into public/team-logos/{treatment}/. Its
// destination is resolved the same way — from a numeric team id and a treatment
// KEY, never a path (scripts/lib/dev-logo-upload.mjs). Vite serves public/
// directly in dev, so an uploaded mark is live on the next request. Its sibling
// /__dev/team-logo-copy takes no body at all — `from`/`to` treatment keys ride
// the query string, and the bytes it writes come off whatever `from` already
// has on disk, so reusing one mark across a club's treatments needs no second
// upload.
//
// The route lives under `/__dev/…` rather than `/api/…` because this repo's
// `api/` directory is reserved for the real Vercel functions (OG previews,
// reveal sync, copy — see root CLAUDE.md), which are edge functions, not
// Vite dev middleware; a shared `/api/` prefix would misleadingly suggest this
// is another one.

// Vercel sets VERCEL_GIT_COMMIT_SHA for every build; `vite dev`/a local
// `vite build` has none, so fall back to the checked-out HEAD. The SHA goes
// into index.html as `<meta name="build-commit">`, NOT into the JS: a define
// or import.meta.env value lands in the entry chunk, so every deploy (even a
// nightly data-only one) renamed ~340 chunks and made every installed PWA
// re-download them (#2873). index.html is one small file. src/lib/buildInfo.js
// reads the tag for the footer's build stamp and the crash reporter.
function resolveBuildCommit() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA
  try {
    return execSync('git rev-parse HEAD').toString().trim()
  } catch {
    return ''
  }
}

function buildCommitMeta() {
  const commit = resolveBuildCommit()
  return {
    name: 'build-commit-meta',
    transformIndexHtml: () =>
      commit ? [{ tag: 'meta', attrs: { name: 'build-commit', content: commit }, injectTo: 'head' }] : [],
  }
}

// The service worker's precache filter (see `manifestTransforms` below). Keeps
// every non-code entry the glob found, and of `assets/`, only the fonts and
// the files the built index.html names (entry script, modulepreloads,
// stylesheet). It runs after the bundle is written, so index.html is on disk.
// An index.html that names no assets means the regex no longer matches Vite's
// output; that throws rather than ship a worker that precaches no code.
function shellOnly(entries) {
  const html = readFileSync(new URL('./dist/index.html', import.meta.url), 'utf8')
  const shell = new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].map((m) => m[1]))
  if (shell.size === 0) throw new Error('shellOnly: dist/index.html names no /assets/ files')
  // The slate (GameSelect) is the one route chunk precached, with its static
  // imports and CSS from Vite's build manifest: it is lazy so other routes skip
  // it, but an installed app that updates online and launches offline at the
  // park must still open on it (#2881).
  const bundle = JSON.parse(readFileSync(new URL('./dist/.vite/manifest.json', import.meta.url), 'utf8'))
  const slateKey = 'src/screens/GameSelect.jsx'
  if (!bundle[slateKey]) throw new Error(`shellOnly: ${slateKey} missing from the build manifest`)
  const walk = (key) => {
    if (shell.has(bundle[key].file)) return
    shell.add(bundle[key].file)
    for (const css of bundle[key].css ?? []) shell.add(css)
    for (const dep of bundle[key].imports ?? []) walk(dep)
  }
  walk(slateKey)
  const manifest = entries.filter(
    (e) => !e.url.startsWith('assets/') || e.url.endsWith('.woff2') || shell.has(e.url),
  )
  return { manifest, warnings: [] }
}

// Buffer a request body, or answer 413 and give up. Resolves null when nothing
// usable arrived (too large, or the socket went away) — in which case the
// response has already been sent or the connection is gone, and the caller
// must not write to it.
function readBody(req, res, maxBytes) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    let done = false
    req.on('data', (chunk) => {
      if (done) return
      size += chunk.length
      if (size > maxBytes) {
        done = true
        res.statusCode = 413
        res.end('body too large')
        req.destroy()
        resolve(null)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      done = true
      resolve(Buffer.concat(chunks))
    })
    req.on('error', () => {
      if (done) return
      done = true
      resolve(null)
    })
  })
}

async function handleStoreSave(req, res, store) {
  const body = await readBody(req, res, DEV_DATA_MAX_BODY_BYTES)
  if (!body) return
  let parsed
  try {
    parsed = JSON.parse(body.toString('utf8') || '{}')
  } catch (err) {
    res.statusCode = 400
    res.end(`invalid JSON: ${err.message}`)
    return
  }
  const problem = store.validate(parsed)
  if (problem) {
    res.statusCode = 400
    res.end(problem)
    return
  }
  try {
    await writeFile(resolveStoreFile(store), serializeStore(parsed))
    res.statusCode = 200
    res.end('ok')
  } catch (err) {
    res.statusCode = 500
    res.end(err.message)
  }
}

// The team and treatment ride in the query string because the body is the PNG
// itself. Both are re-resolved server-side against the treatment allowlist and
// teamAbbr — the strings here are only ever compared, never joined into a path.
async function handleLogoUpload(req, res, query) {
  const params = new URLSearchParams(query)
  const teamId = Number(params.get('teamId'))
  const treatment = params.get('treatment') ?? ''
  const bytes = await readBody(req, res, DEV_LOGO_MAX_BODY_BYTES)
  if (!bytes) return
  try {
    const { problem, status, target } = await saveLogoUpload({ teamId, treatment, bytes })
    if (problem) {
      res.statusCode = status ?? 400
      res.end(problem)
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ file: target.file, url: target.url, caveat: describeLogoCaveat(bytes) }))
  } catch (err) {
    res.statusCode = 500
    res.end(err.message)
  }
}

// No body to read — `from`/`to` are both query params, and the bytes come off
// disk server-side, not the request.
async function handleLogoCopy(req, res, query) {
  const params = new URLSearchParams(query)
  const teamId = Number(params.get('teamId'))
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  try {
    const { problem, status, target, caveat } = await copyLogoUpload({ teamId, from, to })
    if (problem) {
      res.statusCode = status ?? 400
      res.end(problem)
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ file: target.file, url: target.url, caveat }))
  } catch (err) {
    res.statusCode = 500
    res.end(err.message)
  }
}

// Rebuild one club's knockout mark from the pins just saved to mono-ink.json.
// No body and no path: a numeric team id is the entire input, the destination
// is a filename built from it inside the generator's own output directory, and
// the bytes are produced by the same scripts/lib/mono-logo-art.mjs the nightly
// generator uses — so the lab can never write art the generator wouldn't.
async function handleMonoLogo(req, res, query) {
  const teamId = Number(new URLSearchParams(query).get('teamId'))
  if (!Number.isInteger(teamId) || teamId <= 0) {
    res.statusCode = 400
    res.end('teamId must be a positive integer')
    return
  }
  try {
    const { problem, file } = await writeMonoLogo(teamId)
    if (problem) {
      res.statusCode = 400
      res.end(problem)
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ file }))
  } catch (err) {
    res.statusCode = 500
    res.end(err.message)
  }
}

const DEV_MONO_LOGO_ROUTE = 'mono-logo'
const DEV_WPA_ART_ROUTE = 'wpa-art'

// Fill a treatment's WPA slot from one of the club's own marks. No body — the
// source is a `kind:id` key from the closed vocabulary src/lib/logo/markSources.js
// defines, resolved server-side to either a CDN fetch or a file already under
// public/team-logos/ (scripts/lib/dev-logo-upload.mjs).
async function handleWpaArt(req, res, query) {
  const params = new URLSearchParams(query)
  try {
    const result = await fillWpaArt({
      teamId: Number(params.get('teamId')),
      treatment: params.get('treatment') ?? '',
      source: params.get('source') ?? '',
    })
    if (result.problem) {
      res.statusCode = result.status ?? 400
      res.end(result.problem)
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (err) {
    res.statusCode = 500
    res.end(err.message)
  }
}

// The recolored-mark library. The SVG markup is the body (it's text, not a
// JSON store), and the team id and display name ride the query string — the
// name is slugified server-side, so nothing from the request reaches the
// filesystem intact (scripts/lib/dev-custom-marks.mjs).
async function handleCustomMark(req, res, query) {
  const params = new URLSearchParams(query)
  const teamId = Number(params.get('teamId'))
  const name = params.get('name') ?? ''
  const body = await readBody(req, res, DEV_CUSTOM_MARK_MAX_BODY_BYTES)
  if (!body) return
  try {
    const result = await saveCustomMark({ teamId, name, svg: body.toString('utf8') })
    if (result.problem) {
      res.statusCode = result.status ?? 400
      res.end(result.problem)
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (err) {
    res.statusCode = 500
    res.end(err.message)
  }
}

// Point a treatment at a library mark, or clear it (an empty slug). No body —
// this writes a pointer, never art.
async function handleCustomMarkAssign(req, res, query) {
  const params = new URLSearchParams(query)
  try {
    const result = await assignCustomMark({
      teamId: Number(params.get('teamId')),
      treatment: params.get('treatment') ?? '',
      slug: params.get('slug') ?? '',
    })
    if (result.problem) {
      res.statusCode = result.status ?? 400
      res.end(result.problem)
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (err) {
    res.statusCode = 500
    res.end(err.message)
  }
}

// The Eras editor (scripts/lib/dev-season-marks.mjs). /era takes a small JSON
// body, `{ action: 'save' | 'delete', teamId, era?, replaceFrom?, from? }`;
// /era-art takes the SVG as the body with `teamId` and the era's first season
// in the query. Neither names a path.
async function handleEra(req, res) {
  const body = await readBody(req, res, DEV_DATA_MAX_BODY_BYTES)
  if (!body) return
  try {
    const input = JSON.parse(body.toString('utf8') || '{}')
    const result =
      input.action === 'delete'
        ? await deleteEra({ teamId: input.teamId, from: input.from })
        : await saveEra({ teamId: input.teamId, era: input.era ?? {}, replaceFrom: input.replaceFrom ?? null })
    if (result.problem) {
      res.statusCode = result.status ?? 400
      res.end(result.problem)
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (err) {
    res.statusCode = err instanceof SyntaxError ? 400 : 500
    res.end(err.message)
  }
}

async function handleEraArt(req, res, query) {
  const params = new URLSearchParams(query)
  const body = await readBody(req, res, DEV_ERA_ART_MAX_BODY_BYTES)
  if (!body) return
  try {
    const result = await saveEraArt({
      teamId: Number(params.get('teamId')),
      from: Number(params.get('from')),
      bytes: body,
    })
    if (result.problem) {
      res.statusCode = result.status ?? 400
      res.end(result.problem)
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (err) {
    res.statusCode = 500
    res.end(err.message)
  }
}

function devDataSave() {
  return {
    name: 'dev-data-save',
    configureServer(server) {
      server.middlewares.use('/__dev', (req, res) => {
        // `req.url` is the remainder after the mount point, e.g. '/wpa-tuning'
        // or '/team-logo?teamId=140&treatment=alternate'.
        const [routePath, query = ''] = (req.url || '').split('?')
        const key = routePath.replace(/^\/+|\/+$/g, '')
        const isLogo = key === DEV_LOGO_ROUTE
        const isLogoCopy = key === DEV_LOGO_COPY_ROUTE
        const isMonoLogo = key === DEV_MONO_LOGO_ROUTE
        const isCustomMark = key === DEV_CUSTOM_MARK_ROUTE
        const isCustomAssign = key === DEV_CUSTOM_MARK_ASSIGN_ROUTE
        const isWpaArt = key === DEV_WPA_ART_ROUTE
        const isEra = key === DEV_ERA_ROUTE
        const isEraArt = key === DEV_ERA_ART_ROUTE
        const isArtRoute =
          isLogo || isLogoCopy || isMonoLogo || isCustomMark || isCustomAssign || isWpaArt || isEra || isEraArt
        const store = isArtRoute ? null : devDataStore(key)
        if (!isArtRoute && !store) {
          res.statusCode = 404
          res.end('unknown store')
          return
        }
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end('POST only')
          return
        }
        if (isLogo) handleLogoUpload(req, res, query)
        else if (isLogoCopy) handleLogoCopy(req, res, query)
        else if (isMonoLogo) handleMonoLogo(req, res, query)
        else if (isCustomMark) handleCustomMark(req, res, query)
        else if (isCustomAssign) handleCustomMarkAssign(req, res, query)
        else if (isWpaArt) handleWpaArt(req, res, query)
        else if (isEra) handleEra(req, res)
        else if (isEraArt) handleEraArt(req, res, query)
        else handleStoreSave(req, res, store)
      })
    },
  }
}

// https://vite.dev/config/
// Dev ports: 5173/4173 are the default (other tooling may reference them); a
// second server takes `npm run dev -- --port N`. The sibling repo tally-nfl owns
// 5174-5178/4174-4178. strictPort stays on deliberately: a silent
// auto-increment would let one server quietly take a port another is already
// bound to instead of failing loudly.
export default defineConfig({
  // shellOnly reads dist/.vite/manifest.json to find the slate chunk's imports.
  build: { manifest: true },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  plugins: [
    react(),
    buildCommitMeta(),
    devDataSave(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon.svg', 'icons/tally-baseball-mark-180.png'],
      manifest: {
        name: 'Tally Baseball',
        short_name: 'Tally',
        description:
          'Spoiler-safe second-screen companion for scoring baseball games by hand.',
        theme_color: '#1B2A3A',
        background_color: '#F6EFDC',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Offline app shell. API responses are network-first so we never
        // serve a stale (and possibly spoiler-revealing) score from cache.
        // NOTE THE MISSING `json`. The app shell is code, type and art; a
        // dataset is what one PAGE reads. Precaching `**/*.json` made that
        // backwards — every generated file landed in the install by DEFAULT
        // and stayed there until someone remembered to write it into
        // globIgnores below, which is opt-out, per file, forever. It worked
        // exactly as well as that sounds: the list grew to twenty-odd entries
        // and still leaked, most recently 128 KB of umpire-accuracy aggregates
        // that joined every install the day the file was added, unnoticed,
        // with no line of code anywhere saying so.
        //
        // So the default is inverted. A data file is precached only by being
        // named here, and `data/teams.json` is the only one that earns it: the
        // club table is read by nearly every surface, including the one screen
        // that must render with no statsapi request at all (/profile, see
        // api/teams-static.js). Everything else is fetched on demand and kept
        // offline by the NetworkFirst rule below — same availability after a
        // visit, none of the cost before one. A new generator now costs the
        // install nothing, silently, which is the right direction for a
        // mistake to fall.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}', 'data/teams.json'],
        // …and of the built code, only the SHELL: what index.html itself
        // loads, plus the fonts its stylesheet names. The glob above matches
        // every route chunk too (577 entries), and that was the app's biggest
        // request cost: an install fetched all of them, and since every chunk
        // imports the content-hashed index-*.js, each deploy renamed ~150 and
        // every installed copy fetched those again on its next visit. A route
        // chunk now loads the first time its page opens and stays offline
        // through the CacheFirst `/assets/` rule below.
        manifestTransforms: [shellOnly],
        // What is left to exclude, now that `data/**.json` is opted OUT by
        // default above: the ART. Images that a page reaches for a few
        // files at a time, plus the link-preview card,
        // each with its own reason below.
        globIgnores: [
          // Gameday's big-play celebration art (~6.5 MB), also the Animation
          // Lab's. Each role loads after the reveal tap that earns it; an
          // install must not precache every atlas.
          '**/art/ballpark/**',
          // The curated club marks (~2.5 MB even after compress-logos.mjs,
          // across ~10 treatment directories). One slate shows a handful and
          // one game exactly two, so precaching the whole league's art on
          // every install is pure cost — the same reasoning as the mono
          // knockout SVGs below, 1.5x the bytes. The CacheFirst runtime rule
          // below keeps every mark actually seen available offline.
          '**/team-logos/**',
          // The precomputed one-color club marks (~150 files, ~1.7 MB all
          // told — scripts/gen-mono-logos.mjs). One game shows exactly two of
          // them, so precaching the whole league's art on every install would
          // be pure cost; the CacheFirst rule below keeps the ones actually
          // seen available offline.
          '**/data/logos/mono/*.svg',
          // The lockout's TM-free tile marks (30 files, ~180 KB,
          // scripts/logos/gen-clean-logos.mjs): same reasoning as the mono marks.
          '**/data/logos/clean/*.svg',
          // The 1200x630 link-preview card. It is referenced ONLY by absolute
          // URL from index.html's og:image/twitter:image tags, i.e. by social
          // crawlers, which never run a service worker — and no app surface
          // renders it. Precaching it put 85 KB on every install to serve a
          // request that can never come from a page this worker controls.
          '**/og-image.png',
          // Historical club marks (~4.4 MB, 52 files; a team page shows one
          // era at a time). Loaded per page and kept offline by the runtime
          // rule below. /logos/home-run-derby-2026.svg stays precached (the
          // slate's DerbyCard draws it), and so does postseason-marks/: it
          // holds only the current season, which the slate series line uses.
          'logos/historical/**',
        ],
        // NO navigateFallback (#3041). It answered every navigation from the
        // precached shell, so the first launch after a deploy ran the OLD
        // build's HTML. Its chunks were already gone from the server: a
        // startup import failed about a second in, and the repair wiped and
        // reloaded the page. The runtime rule FIRST in the list below asks the
        // network for the page instead, and falls back to the precached shell
        // only offline or after 3 s. Cost: one round trip for a small
        // HTML file on each online launch.
        //
        // The guides at /learn stay out of it: the server renders them
        // (ADR-0053), and the shell at a guide's URL fell through to the slate
        // for every installed reader. scripts/check-sw-learn-fallback.mjs reads
        // that denylist out of the built worker. null, not left out:
        // vite-plugin-pwa defaults a missing value to index.html.
        navigateFallback: null,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.mode === 'navigate' && ![/^\/learn(\/|$)/].some((re) => re.test(url.pathname)),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'bbsbh-pages',
              networkTimeoutSeconds: 3,
              plugins: [{
                // Store nothing: a page kept per URL would hold an older build's HTML,
                // whose code the precache has already dropped (blank offline).
                cacheWillUpdate: async () => null,
                // So offline or after the timeout, the "cached" page is always the
                // precached shell, which matches the precached code.
                cachedResponseWillBeUsed: async () => caches.match('/index.html', { ignoreSearch: true }),
              }],
            },
          },
          {
            // Every whole-file dataset. NetworkFirst keeps them fresh online
            // and usable after a successful visit when the user is offline at
            // the park — which is what makes leaving them out of the install
            // (see globPatterns) a deferral rather than a loss.
            //
            // Matched by SHAPE, not by name. The old pattern listed twelve
            // files by hand and had to be edited for each new one, so a
            // dataset added without that edit was cached nowhere and reloaded
            // on every visit — the same opt-out trap the precache had, one
            // layer down. `/data/{anything}.json` is one path segment deep by
            // construction: sharded sets live in a subdirectory, so they fall
            // through to the uncounted rule below rather than being counted
            // against this one's cap.
            urlPattern: ({ url }) => /^\/data\/[^/]+\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            method: 'GET',
            options: {
              cacheName: 'bbsbh-static-data',
              networkTimeoutSeconds: 3,
              expiration: {
                // Room for one copy of every whole-file dataset with headroom
                // (52 exist on 2026-11-10; raised 48 -> 64 then) — an undersized cap here silently evicts
                // one page's data to admit another's.
                //
                // WHOLE-FILE SNAPSHOTS ONLY, and that is what makes the cap
                // safe to state. The per-record shard sets (one file per
                // player bucket, per club, per matchup) belong to the rule
                // below: their namespaces run to hundreds of URLs, so pointing
                // them at a counted cache means browsing a handful of player
                // pages quietly evicts the standings' data — the exact failure
                // this comment warns about, arriving through the back door.
                maxEntries: 64,
                maxAgeSeconds: 7 * 24 * 60 * 60,
              },
            },
          },
          {
            // The per-record shard sets: one file per player bucket, per club,
            // per matchup, per season-and-club. A reader asks for the ONE
            // record it is showing, so what lands here is what the user
            // actually visited — hundreds of URLs are reachable but only the
            // handful read get stored. Uncounted, like the shard rules below
            // it: an LRU cap sized for a page-snapshot cache would evict a
            // visited page's data on the next player tap.
            urlPattern: ({ url }) =>
              // Career WAR, Savant history, OVR ratings and their history, minor-league seasons, coaching history, coaching staffs and contracts, all bucketed
              // on personId % 100 like the rookie records.
              /^\/data\/(?:war-history|savant-history|ovr|ovr-history|milb-seasons|manager-history|manager-staff|player-contracts)\/\d{2}\.json$/.test(
                url.pathname,
              ) ||
              // A season store (ADR-0086): its seasons.json and one season's
              // files, the league file beside the buckets. Each season adds its
              // own URLs, so it belongs here, uncounted, not in the rule above.
              /^\/data\/(?:fouls|abs|pitch-arsenal|pitch-arsenal-pool|pitch-arsenal-starts|pitch-command|hitter-grid)\/(?:seasons|\d{4}\/[^/]+)\.json$/.test(url.pathname) ||
              // One file per MATCHUP, keyed by the two team ids ascending (former teammates; played for both).
              /^\/data\/(?:former-teammates|played-for-both)\/\d+-\d+\.json$/.test(url.pathname) ||
              // One video-highlight file per club.
              /^\/data\/highlights\/\d+\.json$/.test(url.pathname) ||
              // Team Transactions: one club, one season.
              /^\/data\/team-transactions\/\d{4}\/(?:index|\d+)\.json$/.test(url.pathname) ||
              // Trade Deadline: one season per file. The season list itself is
              // the hardcoded SEASONS array in api/tradeDeadline.js, NOT the
              // generated index.json — nothing in the app reads that file today
              // (gen-trade-deadline.mjs still writes it, and its one reader,
              // loadTradeDeadlineIndex, was dead and has been deleted). The
              // `index` arm is kept so a future reader is covered rather than
              // silently uncached; it simply never fires right now.
              /^\/data\/trade-deadline\/(?:index|\d{4})\.json$/.test(url.pathname) ||
              // Standing out (#2453): one file per season, read only by /outliers.
              /^\/data\/outliers\/\d{4}\.json$/.test(url.pathname) ||
              // The feat index (ADR-0101): nine whole files, read only after a box score's reveal.
              /^\/data\/notable\/(?:nohitters|cycles|tripleplays|immaculate|fourhr|fourstraight|sixdp|firstpitch|itpslam)\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            method: 'GET',
            options: { cacheName: 'bbsbh-record-shards', networkTimeoutSeconds: 3 },
          },
          {
            // The one-color club marks (excluded from precache above). Static
            // art that only changes when a club rebrands, and carries no game
            // data at all — CacheFirst, so a revisited team's mark comes off
            // disk and the two marks a game needs survive going offline at the
            // park. teamLogoUrl (teams.js) appends a `?v=` content hash from
            // mono-logo-manifest.json, so this rule matching on `pathname`
            // alone is deliberate — Workbox still keys the cache on the full
            // URL including that query string, so a corrected mark's changed
            // hash is a cache MISS (fresh network fetch) rather than waiting
            // on this rule's own 30-day expiry.
            urlPattern: ({ url }) => /^\/data\/logos\/(mono|clean)\/\d+\.svg$/.test(url.pathname),
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: 'bbsbh-team-marks',
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
          {
            // Historical club marks, left out of the precache above. No ?v= hash
            // and identity-lab saves overwrite the same file names, so
            // StaleWhileRevalidate: shown from disk, refreshed behind it. Only
            // images are stored: vercel.json rewrites unknown paths to
            // index.html with a 200, and a missing mark must not be cached as HTML.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/logos/historical/'),
            handler: 'StaleWhileRevalidate',
            method: 'GET',
            options: {
              cacheName: 'bbsbh-static-art',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
              plugins: [
                {
                  cacheWillUpdate: async ({ response }) =>
                    response && response.status === 200 &&
                    (response.headers.get('content-type') || '').startsWith('image/')
                      ? response
                      : null,
                },
              ],
            },
          },
          {
            // The curated club marks (excluded from precache above), same
            // static-art rationale as the mono knockouts: CacheFirst so a
            // revisited club's mark comes off disk and survives going offline
            // at the park; an updated upload lands on the next expiry. The
            // cap covers a full league's worth of treatment tiles without
            // letting the cache grow unbounded.
            urlPattern: ({ url }) => /^\/team-logos\//.test(url.pathname),
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: 'bbsbh-curated-logos',
              expiration: {
                maxEntries: 180,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
          {
            // The mlbstatic CDN's own base team-logo SVGs (teams.js's
            // teamLogoUrl 'base' variant / logoCdn.js) — the mark every
            // decorative, no-treatment-context surface draws (standings,
            // leader boards, player/team bios, Headshot.jsx's own logo
            // fallback rung). One small vector per club, so CacheFirst costs
            // almost nothing and saves a CDN round trip on every one of those
            // surfaces after the first visit.
            urlPattern: ({ url }) => url.hostname === 'www.mlbstatic.com',
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: 'bbsbh-cdn-logos',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
          {
            // Gameday batter-figure art (uniforms.js batterFigureUrls) — static
            // PNGs keyed by uniform asset code, ~50 KB each, spoiler-free
            // (ADR-0004 covers statsapi.mlb.com only). CacheFirst stores only 200s, so
            // the <img> must set crossOrigin="anonymous" (the CDN sends
            // access-control-allow-origin: *), as Headshot.jsx does.
            // Scoped to the figure path, not the whole host, like the headshot rule.
            urlPattern: ({ url }) =>
              url.hostname === 'prod-gameday.mlbstatic.com' && url.pathname.includes('/images/batters/'),
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: 'bbsbh-gameday-figures',
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
          {
            // Player headshots (teams.js's realHeadshotUrl / HEADSHOT_BASE) —
            // decorative art keyed by personId, not game data. CacheFirst so
            // the same face recurring across every AtBatCard in the at-bat
            // feed (batter, pitcher, and every notification card — see
            // src/components/playbyplay/) paints from disk after the first
            // fetch; InningViewer's prefetchHeadshots warms a game's whole
            // roster the moment stepping begins, so this rule is what makes
            // that warm actually stick. Headshot <img>s and the prefetch load
            // with crossOrigin (lib/headshot/retry.js): a no-cors <img> yields an
            // opaque response, which CacheFirst never stores (only 200s are).
            // Scoped to the mlb-photos path
            // specifically (not the whole img.mlbstatic.com host) so it
            // never picks up gamePhotos.js's mlb-images originals, which run
            // several MB each and belong to a standalone, unsealed page with
            // no reason to burn a shared cache budget on CacheFirst.
            urlPattern: ({ url }) =>
              url.hostname === 'img.mlbstatic.com' && url.pathname.startsWith('/mlb-photos/'),
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: 'bbsbh-headshots',
              expiration: {
                // Two full 26-man-ish rosters a game, several games a
                // session — headroom for a slate's worth of browsing without
                // letting the cache grow unbounded.
                maxEntries: 400,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
          {
            // The on-demand SPLITS VS TEAM shards and their index (excluded
            // from precache above). NetworkFirst so a fresh nightly copy wins
            // when online but the card still works offline from the last good
            // fetch. They carry no live score (career + past-game data only),
            // so this is spoiler-safe — unlike the score feeds below.
            urlPattern: ({ url }) => url.pathname.startsWith('/data/vs-team-splits/'),
            handler: 'NetworkFirst',
            method: 'GET',
          },
          {
            // The on-demand per-umpire shards — his assignment log and his
            // scored game rows — same rationale as the SPLITS VS TEAM rule above.
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/data/umpires/') ||
              url.pathname.startsWith('/data/umpire-accuracy/'),
            handler: 'NetworkFirst',
            method: 'GET',
          },
          {
            // The on-demand rookie status map and record shards (excluded from
            // precache above), same rationale as the SPLITS VS TEAM rule —
            // career facts only, no live score, so NetworkFirst is
            // spoiler-safe.
            urlPattern: ({ url }) => url.pathname.startsWith('/data/rookies/'),
            handler: 'NetworkFirst',
            method: 'GET',
          },
          {
            // The per-batter season spray buckets (one file per `personId %
            // 100`, ~6 MB across the league, so precaching them would put the
            // whole set on an install to draw one man's card — the same
            // rationale as the SPLITS VS TEAM rule above, and they are already
            // opted out by the inverted globPatterns default). Every ball in
            // them comes from a game that was Final before the nightly sweep
            // touched it, so NetworkFirst is spoiler-safe: a fresh copy when
            // online, the last good one at the park.
            urlPattern: ({ url }) => url.pathname.startsWith('/data/spray/'),
            handler: 'NetworkFirst',
            method: 'GET',
          },
          {
            // The append-only Game Notes archive, one file per club (excluded
            // from precache above). NetworkFirst so the fresh daily copy wins
            // online but the lineup-page button still resolves offline from the
            // last good fetch. Just PDF links (title/date/url) — no live score,
            // so this is spoiler-safe.
            urlPattern: ({ url }) => url.pathname.startsWith('/data/game-notes/'),
            handler: 'NetworkFirst',
            method: 'GET',
          },
          {
            // The per-game callouts bundles, filed by slate date (excluded from
            // precache above). Season aggregates only — spoiler-free — so
            // NetworkFirst is safe: fresh nightly copy when online, last good
            // copy at the park.
            urlPattern: ({ url }) => /^\/data\/callouts\/\d{8}\/\d+\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            method: 'GET',
          },
          {
            // Every other built chunk: the route code left out of the precache
            // by shellOnly. Content-hashed, so a cached copy is never stale and
            // CacheFirst is exact. A deploy's renamed chunks are new URLs; the
            // old ones age out under the cap. Only 200s are stored, so a chunk
            // a deploy removed is never cached as a 404 (main.jsx's
            // vite:preloadError reload handles that tab instead).
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: 'bbsbh-app-chunks',
              expiration: {
                maxEntries: 400,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
          {
            urlPattern: ({ url }) => url.hostname === 'statsapi.mlb.com',
            handler: 'NetworkOnly',
            method: 'GET',
          },
          {
            // Matchup Scout's head-to-head (src/api/scout/headToHead.js). The
            // cutoff date is the only guard against a live read, so the service
            // worker must not add a cache of its own. Same rule as ADR-0004.
            urlPattern: ({ url }) => url.hostname === 'baseballsavant.mlb.com',
            handler: 'NetworkOnly',
            method: 'GET',
          },
          {
            // Outdoor weather (see api/weather.js). Never cached so an "actual
            // at first pitch" reading stays live, same as the score endpoints.
            urlPattern: ({ url }) =>
              url.hostname === 'open-meteo.com' || url.hostname.endsWith('.open-meteo.com'),
            handler: 'NetworkOnly',
            method: 'GET',
          },
        ],
      },
    }),
  ],
})
