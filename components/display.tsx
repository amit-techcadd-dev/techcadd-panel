'use client'
// The person's display choices (lib/display.ts): the live clock in the top bar, the Display menu (theme, language,
// currency), and the layer that shows the panel's words in the chosen language and amounts in the chosen currency.
// That layer only changes text on the screen: what people typed, the database and printed documents stay as they are.
import { useEffect, useRef, useState } from 'react'
import { Check, Clock3, Monitor, Moon, Palette, Sun } from 'lucide-react'
import { asCurrency, CURRENCIES, CURRENCY_COOKIE, LANG_COOKIE, LANGS, THEME_COOKIE, type Currency, type Display, type Lang, type Theme } from '@/lib/display'
import { translate } from '@/lib/i18n-dict'

const setCookie = (k: string, v: string) => { document.cookie = `${k}=${v}; path=/; max-age=31536000; samesite=lax` }
const prefersDark = () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
const applyTheme = (t: Theme) => document.documentElement.classList.toggle('dark-ui', t === 'dark' || (t === 'system' && prefersDark()))

/** India time, ticking every second (drawn only in the browser, so it never shows a stale server time). */
export function LiveClock() {
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => { setNow(new Date()); const t = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(t) }, [])
  if (!now) return <div className="live-clock" aria-hidden><Clock3 size={15} /><span>&nbsp;</span></div>
  const time = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })
  const date = now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <div className="live-clock" title="India time (IST)" data-raw>
      <Clock3 size={15} />
      <span><strong>{time}</strong><small>{date} · IST</small></span>
    </div>
  )
}

export function DisplayMenu({ display }: { display: Display }) {
  const [open, setOpen] = useState(false)
  const [theme, setTheme] = useState<Theme>(display.theme)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const pickTheme = (t: Theme) => { setTheme(t); setCookie(THEME_COOKIE, t); applyTheme(t) }
  // a new language or currency: the page is drawn again in it
  const pick = (cookie: string, v: string) => { setCookie(cookie, v); window.location.reload() }
  const cur = CURRENCIES.find((c) => c.key === display.currency)!
  return (
    <div className="top-menu" ref={ref}>
      <button type="button" className="icon-button display-btn" aria-label="Display: theme, language and currency" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="Display: theme, language, currency">
        <Palette size={18} />{display.currency !== 'INR' && <b className="cur-chip">{cur.symbol}</b>}
      </button>
      {open && (
        <div className="top-pop display-pop" role="menu">
          <p className="dp-head">Theme</p>
          <div className="dp-seg" role="group" aria-label="Theme">
            {([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'Same as computer', Monitor]] as const).map(([k, label, Icon]) => (
              <button key={k} type="button" className={theme === k ? 'on' : ''} aria-pressed={theme === k} onClick={() => pickTheme(k)}><Icon size={15} /><span>{label}</span></button>
            ))}
          </div>
          <p className="dp-head">Language</p>
          <div className="dp-list">
            {LANGS.map((l) => <button key={l.key} type="button" role="menuitemradio" aria-checked={display.lang === l.key} data-raw onClick={() => display.lang !== l.key && pick(LANG_COOKIE, l.key)}>{l.native}<small>{l.label}</small>{display.lang === l.key && <Check size={15} />}</button>)}
          </div>
          <p className="dp-head">Currency</p>
          <div className="dp-list two">
            {CURRENCIES.map((c) => <button key={c.key} type="button" role="menuitemradio" aria-checked={display.currency === c.key} data-raw onClick={() => display.currency !== c.key && pick(CURRENCY_COOKIE, c.key)}><b>{c.symbol}</b> {c.key}{display.currency === c.key && <Check size={15} />}</button>)}
          </div>
          <p className="dp-note">{display.currency === 'INR' ? 'Amounts are entered and saved in rupees; another currency only changes how they are shown, at today’s rate.' : `Amounts shown in ${cur.label} at today’s rate (approximate). They are still entered and saved in rupees; receipts stay in rupees.`}</p>
        </div>
      )}
    </div>
  )
}

// ---- the layer: language and currency on whatever is on the screen ---------------------------------------------------

const SKIP = 'script,style,textarea,input,select,option,[contenteditable],[data-raw],code,pre'
const AMOUNT = /(−|-)?₹\s?(\d[\d,]*(?:\.\d+)?)(\s?(?:K|L|Cr)\b)?/g
const MULT: Record<string, number> = { K: 1e3, L: 1e5, Cr: 1e7 }

function money(rupees: number, currency: Currency, rate: number, compact: boolean) {
  const v = rupees * rate
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, notation: compact ? 'compact' : 'standard', maximumFractionDigits: compact ? 1 : Math.abs(v) < 100 ? 2 : 0 }).format(v)
}

export function DisplayEffects({ display }: { display: Display }) {
  useEffect(() => {
    // the computer's own setting, followed live
    if (display.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      applyTheme('system')
      const on = () => applyTheme('system')
      mq.addEventListener('change', on)
      return () => mq.removeEventListener('change', on)
    }
  }, [display.theme])

  useEffect(() => {
    const lang: Lang = display.lang
    const currency = asCurrency(display.currency)
    if (lang === 'en' && currency === 'INR') return
    document.documentElement.lang = lang
    let rate = 0
    const skip = (n: Node) => !!(n.parentElement && n.parentElement.closest(SKIP))
    const words = (t: Text) => {
      if (lang === 'en') return
      const raw = t.nodeValue ?? ''
      const core = raw.trim()
      if (!core || core.length > 60) return
      const tr = translate(core, lang)
      if (tr) t.nodeValue = raw.replace(core, tr)
    }
    const amounts = (t: Text) => {
      if (currency === 'INR' || !rate) return
      const raw = t.nodeValue ?? ''
      // "₹" in one piece of text and the number in the next (₹{amount} in the code)
      if (/₹\s?$/.test(raw) && t.nextSibling?.nodeType === 3) {
        const next = t.nextSibling as Text
        const m = (next.nodeValue ?? '').match(/^(\d[\d,]*(?:\.\d+)?)(\s?(?:K|L|Cr)\b)?/)
        if (m) {
          const n = Number(m[1].replace(/,/g, '')) * (m[2] ? MULT[m[2].trim()] : 1)
          next.nodeValue = money(n, currency, rate, !!m[2]) + (next.nodeValue ?? '').slice(m[0].length)
          t.nodeValue = raw.replace(/₹\s?$/, '')
          return
        }
      }
      if (!raw.includes('₹')) return
      t.nodeValue = raw.replace(AMOUNT, (_, neg: string | undefined, num: string, suf: string | undefined) => {
        const n = Number(num.replace(/,/g, '')) * (suf ? MULT[suf.trim()] : 1)
        return (neg ? '−' : '') + money(n, currency, rate, !!suf)
      })
    }
    const walk = (root: Node) => {
      if (root.nodeType === 3) { if (!skip(root)) { words(root as Text); amounts(root as Text) } return }
      if (root.nodeType !== 1 || (root as Element).matches(SKIP)) return
      const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const list: Text[] = []
      for (let n = it.nextNode(); n; n = it.nextNode()) list.push(n as Text)
      for (const t of list) if (!skip(t)) { words(t); amounts(t) }
    }
    let queued = new Set<Node>(), frame = 0
    const flush = () => { frame = 0; const q = queued; queued = new Set(); obs.disconnect(); q.forEach((n) => n.isConnected && walk(n)); obs.observe(document.body, OPTS) }
    const obs = new MutationObserver((ms) => {
      for (const m of ms) { if (m.type === 'characterData') queued.add(m.target); else m.addedNodes.forEach((n) => queued.add(n)) }
      if (!frame) frame = requestAnimationFrame(flush)
    })
    const OPTS = { childList: true, subtree: true, characterData: true }
    // only once the page has finished starting up (React checks the text it drew; changing it before that is a mismatch)
    let timer = 0
    const start = () => {
      const go = () => { timer = window.setTimeout(() => { walk(document.body); obs.observe(document.body, OPTS) }, 350) }
      if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true })
    }
    if (currency !== 'INR') {
      let cached: { rates: Record<string, number> } | null = null
      try { cached = JSON.parse(sessionStorage.getItem('fx') ?? 'null') } catch { /* ignore */ }
      const go = (rates: Record<string, number>) => { rate = rates[currency] ?? 0; start() }
      if (cached?.rates) go(cached.rates)
      else fetch('/api/fx').then((r) => r.json()).then((j) => { try { sessionStorage.setItem('fx', JSON.stringify(j)) } catch { /* ignore */ } go(j.rates) }).catch(() => start())
    } else start()
    return () => { obs.disconnect(); if (frame) cancelAnimationFrame(frame); window.clearTimeout(timer) }
  }, [display.lang, display.currency])
  return null
}
