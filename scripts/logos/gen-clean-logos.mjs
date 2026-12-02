// Writes public/data/logos/clean/{teamId}.svg: each MLB club's CDN mark with the
// small TM/(R) glyphs dropped and the viewBox trimmed square around what is left,
// so the mark sits dead centre in a tile. The lockout's logo tiles (ADR-0126) draw
// these in place of player photos (Gary, 2026-12-02).
//
// Run by hand; the output is committed. A mark only changes when a club rebrands.
// It drives the preinstalled Chromium, because a glyph's box is only known once
// the SVG is laid out (paths, transforms and all).
//
//   node scripts/logos/gen-clean-logos.mjs
//
// The rule: a piece is a trademark glyph when its box is under 1% of the mark's
// and its centre sits on the bottom or side edge. Small detail inside the mark (an
// eye, a seam) is kept, and so is a TM drawn inside it (the Cubs'). Look at the
// tiles after a run.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { ALL_MLB_TEAM_IDS } from '../../src/lib/teams.js'
import { logoCdnUrl } from '../../src/lib/logo/logoCdn.js'

const outDir = join(import.meta.dirname, '..', '..', 'public', 'data', 'logos', 'clean')

// Runs in the page: drop the glyphs, return the cleaned markup. A glyph can be its
// own element or one subpath of a bigger path, so each path is split at its
// absolute `M` moves and every piece is measured on its own.
function clean(markup) {
  document.body.innerHTML = markup
  const svg = document.querySelector('svg')
  svg.setAttribute('width', '1000')
  svg.removeAttribute('height')
  const root = svg.getBoundingClientRect()
  const vb = svg.viewBox.baseVal
  const k = vb.width / root.width
  // A piece is a glyph when it is tiny and sits on the mark's bottom or side edge.
  const isGlyph = (r) => {
    const area = (r.width * r.height) / (root.width * root.height)
    const cx = (r.left + r.width / 2 - root.left) / root.width
    const cy = (r.top + r.height / 2 - root.top) / root.height
    return area > 0 && area < 0.01 && (cy > 0.85 || cx > 0.88 || cx < 0.12)
  }
  let dropped = 0
  for (const el of [...svg.querySelectorAll('path,polygon,rect,circle,ellipse,polyline')]) {
    if (el.tagName !== 'path') {
      if (isGlyph(el.getBoundingClientRect())) { el.remove(); dropped++ }
      continue
    }
    const pieces = el.getAttribute('d').split(/(?=M)/)
    if (pieces.length === 1) {
      if (isGlyph(el.getBoundingClientRect())) { el.remove(); dropped++ }
      continue
    }
    const keep = pieces.filter((d) => {
      const probe = el.cloneNode()
      probe.setAttribute('d', d)
      el.after(probe)
      const glyph = isGlyph(probe.getBoundingClientRect())
      probe.remove()
      if (glyph) dropped++
      return !glyph
    })
    if (keep.length) el.setAttribute('d', keep.join(''))
    else el.remove()
  }
  // Trim to what is left, squared about its centre.
  const r = [...svg.querySelectorAll('path,polygon,rect,circle,ellipse,polyline')]
    .map((e) => e.getBoundingClientRect()).filter((q) => q.width && q.height)
  const x1 = Math.min(...r.map((q) => q.left)), y1 = Math.min(...r.map((q) => q.top))
  const x2 = Math.max(...r.map((q) => q.right)), y2 = Math.max(...r.map((q) => q.bottom))
  const w = (x2 - x1) * k, h = (y2 - y1) * k, side = Math.max(w, h)
  const x = vb.x + (x1 - root.left) * k - (side - w) / 2
  const y = vb.y + (y1 - root.top) * k - (side - h) / 2
  svg.setAttribute('viewBox', `${x.toFixed(2)} ${y.toFixed(2)} ${side.toFixed(2)} ${side.toFixed(2)}`)
  svg.removeAttribute('width')
  return { svg: svg.outerHTML, dropped }
}

await mkdir(outDir, { recursive: true })
// CHROMIUM_PATH: a Chrome binary when the bundled one is missing (/opt/pw-browsers/chromium in cloud sessions).
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const page = await browser.newPage()
for (const id of ALL_MLB_TEAM_IDS) {
  const res = await fetch(logoCdnUrl(id))
  if (!res.ok) { console.warn(`${id}: ${res.status}, skipped`); continue }
  const { svg, dropped } = await page.evaluate(clean, await res.text())
  await writeFile(join(outDir, `${id}.svg`), svg + '\n')
  console.log(`${id}: dropped ${dropped} glyph shape(s)`)
}
await browser.close()
