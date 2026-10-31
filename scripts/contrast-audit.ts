// Contrast audit in real (headless) Chrome: every page in the menu, every visible button and link, at rest and while
// hovered; reports text whose contrast with what is behind it is too low (white on white after a hover, grey on grey in
// dark mode…). Read-only: it only hovers, never clicks.
//   BASE_URL=http://localhost:3000 UI_EMAIL=... UI_PASSWORD=... THEME=light|dark tsx scripts/contrast-audit.ts
import { chromium, type Page } from 'playwright-core'

const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const THEME = process.env.THEME ?? 'light'
const MAX_PER_PAGE = Number(process.env.MAX_PER_PAGE ?? 80)

type Hit = { page: string; text: string; cls: string; when: string; fg: string; bg: string; ratio: number }

/** Runs in the page (kept as text: the TypeScript runner would otherwise add helpers the page does not have): contrast
 *  of an element's text against the first solid colour behind it. */
const MEASURE = String.raw`(el) => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean); return { r: +p[0], g: +p[1], b: +p[2], a: p[3] === undefined ? 1 : +p[3] } }
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
  const cs = getComputedStyle(el)
  const fg = parse(cs.color)
  let e = el, bg = null
  while (e) {
    const s = getComputedStyle(e)
    if (s.backgroundImage && s.backgroundImage !== 'none' && !s.backgroundImage.startsWith('url')) return null
    const c = parse(s.backgroundColor)
    if (c && c.a > 0.5) { bg = c; break }
    e = e.parentElement
  }
  if (!fg || !bg || fg.a < 0.3) return null
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x)
  return { ratio: Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100, fg: cs.color, bg: 'rgb(' + bg.r + ', ' + bg.g + ', ' + bg.b + ')' }
}`

const INFO = String.raw`(e) => ({ text: (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40), cls: (e.getAttribute('class') || e.tagName.toLowerCase()).slice(0, 60) })`

async function audit(page: Page, path: string, hits: Hit[]) {
  const els = page.locator('main button:visible, main a:visible, .modal-card button:visible, [role=menu] :is(a,button):visible')
  const n = Math.min(await els.count(), MAX_PER_PAGE)
  for (let i = 0; i < n; i++) {
    const el = els.nth(i)
    const info = (await el.evaluate((e, src) => (0, eval)(src)(e), INFO).catch(() => null)) as { text: string; cls: string } | null
    if (!info || !info.text) continue // icon-only: the icon colour is checked by eye
    for (const when of ['rest', 'hover'] as const) {
      if (when === 'hover') { const ok = await el.hover({ timeout: 800 }).then(() => true, () => false); if (!ok) continue; await page.waitForTimeout(180) }
      const m = (await el.evaluate((e, src) => (0, eval)(src)(e), MEASURE).catch(() => null)) as { ratio: number; fg: string; bg: string } | null
      if (process.env.VERBOSE) console.log(path, when, info.text, JSON.stringify(m))
      if (m && m.ratio < 2.2) hits.push({ page: path, ...info, when, ...m })
    }
  }
  await page.mouse.move(0, 0)
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const ctx = await browser.newContext({ bypassCSP: true, viewport: { width: 1440, height: 1000 }, colorScheme: THEME === 'dark' ? 'dark' : 'light' })
  await ctx.addCookies([{ name: 'ui_theme', value: THEME, url: BASE }])
  const page = await ctx.newPage()
  await page.goto(`${BASE}/login`, { timeout: 400000 })
  await page.fill('input[type=email], input[name=email]', process.env.UI_EMAIL!)
  await page.fill('input[type=password]', process.env.UI_PASSWORD!)
  await page.keyboard.press('Enter')
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 400000 })
  await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle', timeout: 400000 })
  await page.locator('nav.nav-list a.nav-item').first().waitFor({ timeout: 400000 })
  const paths = await page.locator('nav.nav-list a.nav-item').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href')!))
  console.log(`${paths.length} pages`)
  const hits: Hit[] = []
  for (const p of process.env.ONLY ? process.env.ONLY.split(',') : [...new Set(['/account', ...paths])]) {
    await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle', timeout: 400000 }).catch(() => {})
    // the "set up the branch e-mail first" reminder (and any popup on arrival): closed with its own button
    for (let k = 0; k < 3 && (await page.locator('.modal-backdrop').count()); k++) {
      const later = page.locator('.modal-backdrop').getByRole('button', { name: /^(Later|OK)$/ })
      if (await later.count()) await later.first().click().catch(() => {}); else await page.keyboard.press('Escape')
      await page.waitForTimeout(250)
    }
    await audit(page, p, hits)
    process.stdout.write('.')
  }
  console.log()
  const seen = new Set<string>()
  for (const h of hits) {
    const k = `${h.cls}|${h.when}|${h.fg}|${h.bg}`
    if (seen.has(k)) continue
    seen.add(k)
    console.log(`${h.ratio.toFixed(2)}  ${h.when.padEnd(5)} ${h.page.padEnd(22)} “${h.text}”  .${h.cls}  ${h.fg} on ${h.bg}`)
  }
  console.log(`${hits.length} low-contrast states (${seen.size} distinct)`)
  await browser.close()
}
main().catch((e) => { console.error(e); process.exit(1) })
