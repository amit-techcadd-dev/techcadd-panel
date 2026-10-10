'use client'
// Letter Templates (head office): the wording of the internship letters, with {{variables}} for the intern's details.
// Left: the text, simple formatting buttons and every variable (click to insert). Right: the letter as it will print,
// filled with sample details. Issued letters keep the wording they had; a change applies to letters issued after it.
import { useMemo, useRef, useState, useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Bold, Heading1, Heading2, List, ListOrdered, RotateCcw, Save } from 'lucide-react'
import { resetLetterTemplateAction, saveLetterTemplateAction } from '@/app/actions'
import { LetterSheet } from '@/components/letter-body'
import { useNotify } from '@/components/panel-shell'
import { fill } from '@/lib/letters/render'
import { LETTER_TITLE, SAMPLE, VARIABLES, type LetterKind } from '@/lib/letters/standard'

const KNOWN = new Set(VARIABLES.map((v) => v.key))

export function LetterTemplateEditor({ kind, body, edited, updatedAt }: { kind: LetterKind; body: string; edited: boolean; updatedAt: string | null }) {
  const router = useRouter()
  const path = usePathname()
  const notify = useNotify()
  const [text, setText] = useState(body)
  const [find, setFind] = useState('')
  const [pending, start] = useTransition()
  const area = useRef<HTMLTextAreaElement>(null)
  const dirty = text !== body
  const unknown = useMemo(() => [...new Set([...text.matchAll(/\{\{\s*([A-Za-z_]+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !KNOWN.has(k)))], [text])
  const used = useMemo(() => new Set([...text.matchAll(/\{\{\s*([A-Za-z_]+)\s*\}\}/g)].map((m) => m[1])), [text])

  /** Puts text at the cursor (or wraps the selection) and keeps the cursor after it. */
  const insert = (before: string, after = '', linePrefix = false) => {
    const el = area.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    let start = a
    if (linePrefix) start = text.lastIndexOf('\n', a - 1) + 1
    const next = linePrefix ? text.slice(0, start) + before + text.slice(start) : text.slice(0, a) + before + text.slice(a, b) + after + text.slice(b)
    setText(next)
    requestAnimationFrame(() => { el.focus(); const pos = linePrefix ? a + before.length : b + before.length + after.length; el.setSelectionRange(pos, pos) })
  }
  const switchTo = (k: LetterKind) => { if (dirty && !confirm('Leave without saving your changes?')) return; router.push(`${path}?kind=${k}`) }

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Documents / Letter Templates</p>
          <h1>Letter templates</h1>
          <p className="subheading">The wording of the internship letters. Each <code>{'{{variable}}'}</code> is replaced by the intern&apos;s details when a letter is made. A change applies to letters issued after you save; letters already issued keep their wording.</p>
        </div>
      </div>

      <div className="cd-tabs" role="tablist">
        {(Object.keys(LETTER_TITLE) as LetterKind[]).map((k) => <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => switchTo(k)}>{LETTER_TITLE[k]}</button>)}
      </div>

      <div className="te-layout">
        <div className="panel te-edit">
          <div className="te-tools" role="toolbar" aria-label="Formatting">
            <button type="button" title="Title (# at the start of a line)" onClick={() => insert('# ', '', true)}><Heading1 size={15} /></button>
            <button type="button" title="Section heading (## at the start of a line)" onClick={() => insert('## ', '', true)}><Heading2 size={15} /></button>
            <button type="button" title="Bold (**text**)" onClick={() => insert('**', '**')}><Bold size={15} /></button>
            <button type="button" title="Numbered line (1. at the start)" onClick={() => insert('1. ', '', true)}><ListOrdered size={15} /></button>
            <button type="button" title="Bullet (- at the start)" onClick={() => insert('- ', '', true)}><List size={15} /></button>
            <span className="te-status">{edited ? `Edited${updatedAt ? ` ${new Date(updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}` : 'Standard wording'}{dirty ? ' · unsaved changes' : ''}</span>
          </div>
          <textarea ref={area} className="te-text" value={text} onChange={(e) => setText(e.target.value)} spellCheck aria-label="Letter text" />
          {unknown.length > 0 && <p className="te-warn">Not a variable: {unknown.map((k) => `{{${k}}}`).join(', ')}. Check the spelling against the list below.</p>}
          <div className="te-actions">
            <button type="button" className="button secondary" disabled={pending || (!edited && !dirty)} onClick={() => { if (!confirm('Go back to the standard wording? Your changes to this letter are removed.')) return; start(async () => { const r = await resetLetterTemplateAction(kind); if (!r.ok) return notify(r.error); notify('Back to the standard wording'); router.refresh() }) }}><RotateCcw size={14} /> Reset to standard</button>
            <button type="button" className="button secondary" disabled={!dirty || pending} onClick={() => setText(body)}>Undo changes</button>
            <button type="button" className="button primary" disabled={!dirty || pending || unknown.length > 0} onClick={() => start(async () => { const r = await saveLetterTemplateAction(kind, text); if (!r.ok) return notify(r.error); notify('Template saved'); router.refresh() })}><Save size={14} /> {pending ? 'Saving…' : 'Save'}</button>
          </div>

          <div className="te-vars">
            <div className="te-vars-head"><strong>Variables</strong><span>Click one to put it where the cursor is.</span><input value={find} placeholder="Find…" onChange={(e) => setFind(e.target.value)} /></div>
            <ul>
              {VARIABLES.filter((v) => !find || `${v.key} ${v.label}`.toLowerCase().includes(find.toLowerCase())).map((v) => (
                <li key={v.key}><button type="button" className={used.has(v.key) ? 'used' : ''} title={`Example: ${v.example}`} onClick={() => insert(`{{${v.key}}}`)}><code>{`{{${v.key}}}`}</code><span>{v.label}</span></button></li>
              ))}
            </ul>
          </div>
        </div>

        <div className="te-preview">
          <p className="section-hint" style={{ margin: '0 0 8px' }}>Preview with sample details — this is how the letter prints.</p>
          <div className="te-paper"><LetterSheet text={fill(text, SAMPLE)} refNo={SAMPLE.ref_no} date={SAMPLE.date} /></div>
        </div>
      </div>
    </section>
  )
}
