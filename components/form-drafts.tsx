'use client'
// Draft auto-save for every form in the panel. While someone types in a pop-up or a form, what they changed is kept on
// this device (localStorage, per signed-in person); if the pop-up closes or the page is left by mistake, opening it
// again fills the changes back in, with a bar to keep or discard them. Saving clears the draft. Nothing per form: one
// listener on the document finds the form a field is in, so every existing and new form gets it.
//
// A "draft scope" is the nearest [data-draft] (a page editor that is not a form), else the pop-up ([role=dialog] /
// .modal-card), else the <form>. A bare <form> needs two or more typed fields, so search boxes and filters are left
// alone. Never kept: passwords, files, hidden fields, Aadhaar / OTP / card / account numbers, anything inside
// [data-no-draft]. Drafts are dropped after 7 days and on sign-out (clearDrafts).
import { useEffect, useRef, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'

const PREFIX = 'tc_draft:'
const MAX_AGE = 7 * 24 * 3600 * 1000
const SKIP_TYPES = new Set(['password', 'file', 'hidden', 'submit', 'button', 'reset', 'image', 'search'])
const TYPED = new Set(['text', 'email', 'tel', 'number', 'date', 'datetime-local', 'time', 'month', 'url', ''])
const SENSITIVE = /aadha?ar|password|otp|\bpin\b|cvv|card\s*(no|number)|account\s*(no|number)|ifsc/i
// a main button that saves (a click on it, or a form submit, means the draft can go once the save goes through)
const SAVES = /^(save|submit|create|add|update|send|issue|register|request|approve|confirm|apply|record|book|done|finish)\b/i
// changes by the clock (a "now" default): left out of what tells one record's form from another's
const CLOCK = new Set(['date', 'datetime-local', 'time', 'month'])

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
type Val = string | boolean
type Draft = { at: number; title: string; values: Record<string, Val> }
type Scope = { el: HTMLElement; key: string; title: string; initial: Map<string, Val>; restored: Set<string>; discarded: boolean; savedAt: number; shown: boolean }

/** Removes every draft kept on this device (sign-out). */
export function clearDrafts() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k) } catch { /* storage off */ }
}

const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) }
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
const autoId = (id: string) => !id || /^[:«_]r|[:«»]/.test(id)

function labelOf(el: Field): string {
  const lab = el.labels?.[0]
  if (!lab) return ''
  const c = lab.cloneNode(true) as HTMLElement
  c.querySelectorAll('input, select, textarea, button, small, mark').forEach((n) => n.remove())
  return clean(c.textContent)
}

function keyable(el: Field): boolean {
  if (el.closest('[data-no-draft]')) return false
  if (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type)) return false
  const hint = `${el.name} ${el.id} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('placeholder') ?? ''} ${labelOf(el)} ${el.autocomplete ?? ''}`
  return !SENSITIVE.test(hint) && !/one-time-code|cc-/.test(el.autocomplete ?? '')
}

/** The fields of a scope that a draft keeps, each with a key that finds it again (its name, label, placeholder…). */
function fieldsOf(scope: HTMLElement): [string, Field][] {
  const seen = new Map<string, number>()
  const out: [string, Field][] = []
  scope.querySelectorAll<Field>('input, textarea, select').forEach((el) => {
    if (!keyable(el)) return
    // a field inside an inner scope (a form inside a pop-up) belongs to the pop-up: the nearest [data-draft] / pop-up wins
    if (scopeOf(el) !== scope) return
    let base = clean(el.name) || clean(el.getAttribute('aria-label')) || labelOf(el) || clean(el.getAttribute('placeholder')) || (autoId(el.id) ? '' : el.id) || el.tagName.toLowerCase()
    if (el instanceof HTMLInputElement && el.type === 'radio') base += `=${el.value}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    out.push([n > 1 ? `${base}#${n}` : base, el])
  })
  return out
}

function scopeOf(el: Element): HTMLElement | null {
  const s = (el.closest('[data-draft]') ?? el.closest('[role="dialog"], .modal-card') ?? el.closest('form')) as HTMLElement | null
  if (!s || s.closest('[data-no-draft]') || s.getAttribute('role') === 'search') return null
  return s
}

const valueOf = (el: Field): Val => (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value)

/** Sets a field as if typed, so React's onChange runs. False when it cannot yet (a choice not loaded in a list). */
function setValue(el: Field, v: Val): boolean {
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    if (el.checked !== v) el.click()
    return true
  }
  if (el instanceof HTMLSelectElement && ![...el.options].some((o) => o.value === v)) return false
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, String(v))
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  return true
}

const when = (t: number) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function FormDrafts({ owner }: { owner: string }) {
  const [bar, setBar] = useState<{ key: string; title: string; at: number } | null>(null)
  const api = useRef<{ discard: (key: string) => void } | null>(null)

  useEffect(() => {
    const ns = `${PREFIX}${hash(owner)}:`
    const scopes = new Map<HTMLElement, Scope>()
    const timers = new Map<HTMLElement, number>()

    // old drafts go
    try {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith(PREFIX)) continue
        const d = JSON.parse(localStorage.getItem(k) ?? 'null') as Draft | null
        if (!d || Date.now() - d.at > MAX_AGE) localStorage.removeItem(k)
      }
    } catch { /* storage off */ }

    const read = (key: string): Draft | null => { try { return JSON.parse(localStorage.getItem(ns + key) ?? 'null') } catch { return null } }
    const write = (key: string, d: Draft | null) => {
      try { if (d && Object.keys(d.values).length) localStorage.setItem(ns + key, JSON.stringify(d)); else localStorage.removeItem(ns + key) } catch { /* full or off */ }
    }

    const track = (el: HTMLElement): Scope | null => {
      const had = scopes.get(el)
      if (had) return had
      const fields = fieldsOf(el)
      const isForm = el.tagName === 'FORM' && !el.hasAttribute('data-draft')
      // a bare form: only one with two or more typed fields (not a search box or the filters)
      if (isForm && fields.filter(([, f]) => f instanceof HTMLTextAreaElement || (f instanceof HTMLInputElement && TYPED.has(f.type))).length < 2) return null
      if (!fields.length) return null
      const title = clean(el.getAttribute('data-draft') || el.getAttribute('aria-label') || el.querySelector('h1, h2, h3')?.textContent) || 'form'
      const index = isForm ? [...document.querySelectorAll('form')].indexOf(el as HTMLFormElement) : 0
      // what the form starts with is part of the key: one student's edit form never gets another's draft, while a
      // blank "new" form finds its draft again
      const start = fields.filter(([, f]) => !(f instanceof HTMLInputElement && CLOCK.has(f.type))).map(([k, f]) => `${k}=${valueOf(f)}`).join('\u0001')
      const s: Scope = { el, key: hash(`${location.pathname}|${title}|${index}|${start}`), title, initial: new Map(), restored: new Set(), discarded: false, savedAt: 0, shown: false }
      scopes.set(el, s)
      return s
    }

    // new fields: remember what they started with, then put the draft back in
    const scan = () => {
      const found = new Set<HTMLElement>()
      document.querySelectorAll<Field>('input, textarea, select').forEach((f) => { const s = scopeOf(f); if (s) found.add(s) })
      found.forEach((el) => {
        const s = track(el)
        if (!s) return
        const draft = s.discarded ? null : read(s.key)
        for (const [k, f] of fieldsOf(el)) {
          if (!s.initial.has(k)) s.initial.set(k, valueOf(f))
          if (!draft || s.restored.has(k) || !(k in draft.values)) continue
          if (draft.values[k] === valueOf(f)) { s.restored.add(k); continue }
          if (setValue(f, draft.values[k])) {
            s.restored.add(k)
            if (!s.shown) { s.shown = true; setBar({ key: s.key, title: s.title, at: draft.at }) }
          }
        }
        // a draft that only says what the form already shows (saved since): gone
        if (draft && !s.shown && Object.entries(draft.values).every(([k, v]) => !s.initial.has(k) || s.initial.get(k) === v) && [...Object.keys(draft.values)].every((k) => s.initial.has(k))) write(s.key, null)
      })
      // closed after a save: the draft goes
      for (const [el, s] of scopes) {
        if (el.isConnected) continue
        if (s.savedAt && Date.now() - s.savedAt < 60_000) write(s.key, null)
        scopes.delete(el)
        setBar((b) => (b?.key === s.key ? null : b))
      }
    }

    const save = (s: Scope) => {
      if (s.discarded) return
      const old = read(s.key)
      const values: Record<string, Val> = { ...(old?.values ?? {}) }
      for (const [k, f] of fieldsOf(s.el)) {
        const v = valueOf(f)
        if (!s.initial.has(k)) s.initial.set(k, v)
        if (v === s.initial.get(k)) delete values[k]
        else if (typeof v !== 'string' || v.length <= 100_000) values[k] = v
      }
      write(s.key, { at: Date.now(), title: s.title, values })
    }

    const onInput = (e: Event) => {
      const t = e.target
      if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) || !e.isTrusted) return
      const el = scopeOf(t)
      if (!el || !keyable(t)) return
      const s = track(el)
      if (!s) return
      const k = fieldsOf(el).find(([, f]) => f === t)?.[0]
      if (k) s.restored.add(k) // typed by hand: not put back over
      window.clearTimeout(timers.get(el))
      timers.set(el, window.setTimeout(() => save(s), 400))
    }

    // a save: once the pop-up closes (or the page moves on) the draft goes; still open a while later with no error
    // shown, the form saved in place, so what it shows now is the starting point
    const saved = (el: HTMLElement | null) => {
      const s = el && scopes.get(el)
      if (!s) return
      window.clearTimeout(timers.get(el!))
      save(s)
      s.savedAt = Date.now()
      if (s.el.closest('[role="dialog"], .modal-card')) return // a pop-up: its draft goes when it closes
      window.setTimeout(() => {
        if (!s.el.isConnected || [...s.el.querySelectorAll('[role="alert"]')].some((a) => a.textContent?.trim())) return
        write(s.key, null)
        for (const [k, f] of fieldsOf(s.el)) s.initial.set(k, valueOf(f))
        setBar((b) => (b?.key === s.key ? null : b))
      }, 5000)
    }
    const onSubmit = (e: Event) => { if (e.target instanceof HTMLElement) saved(scopeOf(e.target) ?? (e.target as HTMLElement)) }
    const onClick = (e: MouseEvent) => {
      const b = (e.target as Element | null)?.closest?.('button')
      // a submit button comes as a submit; otherwise only a main ("primary") button that saves
      if (!b || b.type === 'submit' || !b.classList.contains('primary') || !SAVES.test(clean(b.textContent))) return
      saved(scopeOf(b))
    }

    let frame = 0
    const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; scan() }) }
    const mo = new MutationObserver(later)
    mo.observe(document.body, { childList: true, subtree: true })
    const flush = () => { for (const [el, s] of scopes) if (timers.has(el)) save(s) }
    document.addEventListener('input', onInput, true)
    document.addEventListener('change', onInput, true)
    document.addEventListener('submit', onSubmit, true)
    document.addEventListener('click', onClick, true)
    window.addEventListener('pagehide', flush)
    scan()

    api.current = {
      discard: (key) => {
        for (const s of scopes.values()) {
          if (s.key !== key) continue
          s.discarded = true
          // after the click's own React update: each field's change then runs on its own, as typing does
          window.setTimeout(() => { for (const [k, f] of fieldsOf(s.el)) if (s.restored.has(k) && s.initial.has(k) && valueOf(f) !== s.initial.get(k)) setValue(f, s.initial.get(k)!) }, 0)
        }
        write(key, null)
        setBar(null)
      },
    }
    return () => {
      flush()
      mo.disconnect()
      cancelAnimationFrame(frame)
      document.removeEventListener('input', onInput, true)
      document.removeEventListener('change', onInput, true)
      document.removeEventListener('submit', onSubmit, true)
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('pagehide', flush)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [owner])

  if (!bar) return null
  return (
    <div className="draft-bar" role="status" data-no-draft>
      <RotateCcw size={15} />
      <span><strong>Unsaved draft put back</strong> · {bar.title === 'form' ? 'your changes' : bar.title} from {when(bar.at)}. Check it and save.</span>
      <button type="button" className="filter-button" onClick={() => api.current?.discard(bar.key)}>Discard draft</button>
      <button type="button" className="icon-button" aria-label="Close" onClick={() => setBar(null)}><X size={15} /></button>
    </div>
  )
}
