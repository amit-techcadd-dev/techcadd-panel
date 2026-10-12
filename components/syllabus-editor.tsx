'use client'
// A course's syllabus: modules and their topics, in teaching order, plus an optional syllabus file (PDF).
// Trainers tick topics off it as they teach; students see it with what is done. Head office, a branch manager or
// the academic manager edits it (others see it read-only).
import { useEffect, useState, useTransition } from 'react'
import { ArrowDown, ArrowUp, FileText, Plus, Trash2, Upload } from 'lucide-react'
import { removeSyllabusFileAction, saveSyllabusAction, syllabusAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import type { Syllabus } from '@/modules/teaching/service'

type Row = { key: string; id: string | null; module: string; title: string }
let seq = 0
const blank = (module = ''): Row => ({ key: `n${++seq}`, id: null, module, title: '' })

export function SyllabusEditor({ courseId, course, canEdit, fresh, onClose, onSaved }: {
  courseId: string; course: string; canEdit: boolean; fresh?: boolean; onClose: () => void; onSaved: (m: string) => void
}) {
  const [data, setData] = useState<Syllabus | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [file, setFile] = useState<File | null>(null)
  const load = () => syllabusAction(courseId).then((r) => {
    if (!r.ok) return setError(r.error)
    setData(r.data!)
    setRows(r.data!.topics.length ? r.data!.topics.map((t) => ({ key: t.id, id: t.id, module: t.module ?? '', title: t.title })) : [blank('Module 1')])
  })
  useEffect(() => { void load() }, [courseId]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rows.length) return; const n = [...rows]; [n[i], n[j]] = [n[j], n[i]]; setRows(n) }
  const save = () => start(async () => {
    setError('')
    const list = rows.filter((r) => r.title.trim())
    const r = await saveSyllabusAction(courseId, list.map((x) => ({ id: x.id, module: x.module || null, title: x.title, details: null })))
    if (!r.ok) return setError(r.error)
    if (file) {
      const fd = new FormData(); fd.set('what', 'syllabus'); fd.set('courseId', courseId); fd.set('file', file)
      const u = await fetch('/api/teaching', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'The file could not be sent' }))
      if (!u.ok) return setError(u.error)
    }
    onSaved(`Syllabus saved: ${list.length} topic${list.length === 1 ? '' : 's'}`)
  })
  const modules = [...new Set(rows.map((r) => r.module).filter(Boolean))]
  return (
    <Modal title={`Syllabus — ${course}`} onClose={onClose}>
      {fresh && <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Course added. Now set its syllabus: trainers tick these topics as they teach, and students see their progress.</p>}
      {!data ? <p className="section-hint">Loading…</p> : !canEdit ? (
        <div className="syl-view">
          {data.topics.length ? data.topics.map((t, i) => <div key={t.id}>{(i === 0 || data.topics[i - 1].module !== t.module) && t.module && <h4>{t.module}</h4>}<p><b>{i + 1}.</b> {t.title}</p></div>) : <p className="section-hint">No syllabus set yet.</p>}
          {data.file && <a className="filter-button" href={`/api/syllabus/${courseId}`}><FileText size={14} /> {data.file.name}</a>}
        </div>
      ) : (
        <>
          <datalist id="syl-modules">{modules.map((m) => <option key={m} value={m} />)}</datalist>
          <div className="syl-rows">
            <div className="syl-head"><span>#</span><span>Module (optional)</span><span>Topic</span><span /></div>
            {rows.map((r, i) => (
              <div key={r.key} className="syl-row">
                <span className="syl-no">{i + 1}</span>
                <input list="syl-modules" value={r.module} placeholder="e.g. Module 1: Basics" onChange={(e) => set(i, { module: e.target.value })} aria-label={`Module of topic ${i + 1}`} />
                <input value={r.title} placeholder="Topic taught in a class" autoFocus={!r.id && i === rows.length - 1 && rows.length > 1}
                  onChange={(e) => set(i, { title: e.target.value })} aria-label={`Topic ${i + 1}`}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setRows([...rows.slice(0, i + 1), blank(r.module), ...rows.slice(i + 1)]) } }} />
                <span className="syl-act">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><ArrowUp size={13} /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Move down"><ArrowDown size={13} /></button>
                  <button type="button" onClick={() => setRows(rows.length > 1 ? rows.filter((_, k) => k !== i) : [blank()])} aria-label="Remove topic"><Trash2 size={13} /></button>
                </span>
              </div>
            ))}
          </div>
          <div className="syl-tools">
            <button type="button" className="filter-button" onClick={() => setRows([...rows, blank(rows[rows.length - 1]?.module ?? '')])}><Plus size={14} /> Add topic</button>
            <span className="section-hint" style={{ margin: 0 }}>Enter in a topic adds the next one. A topic with an empty title is left out.</span>
          </div>
          <div className="syl-file">
            <FileText size={16} />
            {data.file && !file ? <span>Syllabus file: <a href={`/api/syllabus/${courseId}`}>{data.file.name}</a> <button type="button" className="link-button" onClick={() => start(async () => { const r = await removeSyllabusFileAction(courseId); if (!r.ok) return setError(r.error); await load() })}>remove</button></span>
              : <span>{file ? file.name : 'A syllabus file (PDF) students and trainers can download — optional'}</span>}
            <label className="filter-button" style={{ marginLeft: 'auto', cursor: 'pointer' }}><Upload size={14} /> {data.file || file ? 'Replace' : 'Upload'}<input type="file" accept="application/pdf,image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          </div>
          <Err msg={error} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>{fresh ? 'Later' : 'Cancel'}</button><button type="button" className="button primary" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save syllabus'}</button></div>
        </>
      )}
      {!canEdit && <div className="modal-actions"><button type="button" className="button primary" onClick={onClose}>Close</button></div>}
    </Modal>
  )
}
