'use client'
// Bulk Upload: a card per kind (random calls, leads & enquiries, admissions, payments, expenses). The popup goes in
// three steps: 1) tick the columns (required ones stay ticked) and how many follow-ups, 2) download that sample
// (Excel with drop-down lists, or CSV), 3) upload the filled file: "Check file" lists every problem by line without
// saving anything, then "Upload" saves the good rows. Problems can be downloaded to fix and upload again.
import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowRightLeft, Globe, Handshake, BadgePercent, BookOpen, CalendarCheck, CheckCircle2, Download, FileSpreadsheet, FileUp, Layers, PhoneCall, ReceiptIndianRupee, School, Sheet, UserCog, UserPen, UserPlus, Users, UsersRound, WalletCards } from 'lucide-react'
import { Err, Modal } from '@/components/modal'
import { useNotify } from '@/components/panel-shell'
import { useNavRouter } from '@/components/nav-progress'
import { fuLabel, KINDS, MAX_FOLLOW_UPS, sampleColumns, type Kind } from '@/lib/import/bulk-spec'
import type { UploadReport } from '@/modules/import/bulk'

const ICON: Record<Kind, typeof PhoneCall> = {
  calls: PhoneCall, leads: Users, web_leads: Globe, college_leads: School, b2b_leads: Handshake, transfers: ArrowRightLeft, registrations: UserPlus, student_details: UserPen, payments: WalletCards, discounts: BadgePercent, expenses: ReceiptIndianRupee,
  courses: BookOpen, course_categories: Layers, staff: UserCog, batches: School, batch_members: UsersRound, attendance: CalendarCheck,
}

export function BulkUpload({ kinds, isSuper, branches, actingBranchId, canFollowUp }: {
  kinds: Kind[]; isSuper: boolean; branches: { id: string; name: string }[]; actingBranchId: string | null; canFollowUp: { calls: boolean; leads: boolean }
}) {
  const [open, setOpen] = useState<Kind | null>(null)
  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Administration / Bulk Upload</p>
          <h1>Bulk upload</h1>
          <p className="subheading">Bring in many records at once. Pick what to upload, tick the columns you have, download that sample sheet, fill it in Excel and upload it. Every row is checked by the same rules as the screens; nothing is sent to the people uploaded.</p>
        </div>
      </div>
      <div className="bu-cards">
        {kinds.map((k) => {
          const Icon = ICON[k], d = KINDS[k]
          return (
            <button type="button" key={k} className="panel bu-card" onClick={() => setOpen(k)}>
              <span className="bu-ico"><Icon size={20} /></span>
              <strong>{d.label}</strong>
              <span>{d.about}</span>
              <small>{d.fields.length} columns{d.followUps ? ` · up to ${MAX_FOLLOW_UPS} follow-ups` : ''}</small>
            </button>
          )
        })}
        {!kinds.length && <p className="section-hint">You have no “Bulk upload” ticks. Ask head office to give them (Roles &amp; Permissions).</p>}
      </div>
      {open && <Wizard kind={open} isSuper={isSuper} branches={branches} actingBranchId={actingBranchId} followUpsAllowed={open === 'calls' ? canFollowUp.calls : open === 'leads' ? canFollowUp.leads : false} onClose={() => setOpen(null)} />}
    </section>
  )
}

export function Wizard({ kind, isSuper, branches, actingBranchId, followUpsAllowed, onClose }: {
  kind: Kind; isSuper: boolean; branches: { id: string; name: string }[]; actingBranchId: string | null; followUpsAllowed: boolean; onClose: () => void
}) {
  const notify = useNotify()
  const router = useNavRouter()
  const d = KINDS[kind]
  const [step, setStep] = useState(1)
  const [branch, setBranch] = useState(actingBranchId ?? '')
  // every column ticked at first; follow-ups: 3 (calls and leads)
  const [chosen, setChosen] = useState<Set<string>>(() => new Set([...d.fields.map((f) => f.key), ...(d.followUps ?? []).map((f) => `fu_${f.key}`)]))
  const [fu, setFu] = useState(d.followUps && followUpsAllowed ? 3 : 0)
  const [file, setFile] = useState<File | null>(null)
  const [report, setReport] = useState<UploadReport | null>(null)
  const [busy, setBusy] = useState<'check' | 'upload' | null>(null)
  const [err, setErr] = useState('')
  const groups = useMemo(() => [...new Set(d.fields.map((f) => f.group))], [d])
  const cols = sampleColumns(kind, [...chosen], fu)
  const toggle = (k: string) => setChosen((c) => { const n = new Set(c); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const sampleUrl = (format: 'xlsx' | 'csv') => `/api/bulk/sample?${new URLSearchParams({ kind, cols: [...chosen].join(','), fu: String(fu), format, ...(isSuper && branch ? { branch } : {}) })}`

  const send = async (check: boolean) => {
    if (!file) return setErr('Choose the filled-in file')
    if (isSuper && !branch && !d.anyBranch) return setErr('Pick the branch to upload into')
    setErr(''); setBusy(check ? 'check' : 'upload')
    const fd = new FormData(); fd.set('kind', kind); fd.set('file', file); if (check) fd.set('check', '1'); if (isSuper && !d.anyBranch) fd.set('branch', branch)
    const r = await fetch('/api/bulk/upload', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed: check your connection and try again' }))
    setBusy(null)
    if (!r.ok) { setReport(null); return setErr(r.error) }
    setReport(r.report)
    if (!check && r.report.created) router.refresh()
    if (!check) notify(`${r.report.created} uploaded${r.report.skipped ? `, ${r.report.skipped} already there` : ''}${r.report.rejects.length ? `, ${r.report.rejects.length} with problems` : ''}`)
  }
  const problemsCsv = () => {
    if (!report) return
    const q = (x: string) => (/[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)
    const body = ['Line,Name,Problem', ...report.rejects.map((x) => [String(x.line), q(x.name), q(x.reason)].join(','))].join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + body], { type: 'text/csv' }))
    a.download = `${kind}-problems.csv`; a.click(); URL.revokeObjectURL(a.href)
  }

  return (
    <Modal title={`Bulk upload — ${d.label}`} onClose={onClose} wide>
      <ol className="bu-steps">{['Columns', 'Sample sheet', 'Upload'].map((s, i) => <li key={s} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}><b>{step > i + 1 ? <CheckCircle2 size={14} /> : i + 1}</b>{s}</li>)}</ol>

      {isSuper && !d.anyBranch && (
        <div className="wl-form" style={{ marginBottom: 12 }}><label className="wide">Branch to upload into<span className="required-mark">*</span>
          <select value={branch} onChange={(e) => setBranch(e.target.value)}><option value="">Choose…</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div>
      )}

      {step === 1 && (
        <>
          <p className="section-hint" style={{ marginTop: 0 }}>Tick the columns you have. Required columns (*) are always in the sheet. {d.dedupe}</p>
          <div className="bu-actions-row">
            <button type="button" className="filter-button" onClick={() => setChosen(new Set([...d.fields.map((f) => f.key), ...(d.followUps ?? []).map((f) => `fu_${f.key}`)]))}>Tick all</button>
            <button type="button" className="filter-button" onClick={() => setChosen(new Set())}>Only required</button>
          </div>
          <div className="bu-groups">
            {groups.map((g) => (
              <fieldset key={g} className="bu-group"><legend>{g}</legend>
                {d.fields.filter((f) => f.group === g).map((f) => (
                  <label key={f.key} title={f.hint}><input type="checkbox" checked={f.required || chosen.has(f.key)} disabled={f.required} onChange={() => toggle(f.key)} />{f.label}{f.required && <span className="required-mark">*</span>}</label>
                ))}
              </fieldset>
            ))}
            {d.followUps && (
              <fieldset className="bu-group bu-fu"><legend>Follow-ups</legend>
                {followUpsAllowed ? <>
                  <label className="bu-fu-n">How many follow-ups at most?<select value={fu} onChange={(e) => setFu(Number(e.target.value))}>{Array.from({ length: MAX_FOLLOW_UPS + 1 }, (_, n) => <option key={n} value={n}>{n === 0 ? 'None' : n}</option>)}</select></label>
                  {fu > 0 && <>
                    <small className="reg-note">Each follow-up gets these columns (e.g. “{fuLabel(1, d.followUps[0])}”, “{fuLabel(2, d.followUps[0])}”…). Leave the ones a person did not have empty.</small>
                    {d.followUps.map((f) => <label key={f.key} title={f.hint}><input type="checkbox" checked={f.required || chosen.has(`fu_${f.key}`)} disabled={f.required} onChange={() => toggle(`fu_${f.key}`)} />Follow-up … {f.label}{f.required && <span className="required-mark">*</span>}</label>)}
                  </>}
                </> : <small className="reg-note">Uploading follow-ups needs “Follow up” in this area.</small>}
              </fieldset>
            )}
          </div>
          <p className="section-hint">{cols.length} columns in the sheet{fu ? `, including ${fu} follow-up${fu === 1 ? '' : 's'}` : ''}.</p>
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className="button primary" onClick={() => setStep(2)}>Next <ArrowRight size={15} /></button></div>
        </>
      )}

      {step === 2 && (
        <>
          <div className="bu-download">
            <FileSpreadsheet size={34} />
            <div>
              <strong>Your sample sheet: {cols.length} columns</strong>
              <span>Excel has drop-down lists for courses, sources, statuses, staff… (sheet “Lists”) and an “Instructions” sheet explaining every column. Fill one row per record from row 2; the grey row is an example to overwrite.</span>
              <div className="bu-actions-row" style={{ marginTop: 10 }}>
                <a className="button primary" href={sampleUrl('xlsx')} download onClick={() => (isSuper && !branch ? (setErr('Pick the branch first: its staff go in the drop-down'), undefined) : undefined)}><Download size={15} /> Download Excel (.xlsx)</a>
                <a className="button secondary" href={sampleUrl('csv')} download><Sheet size={15} /> CSV</a>
              </div>
            </div>
          </div>
          <details className="bu-cols"><summary>The columns</summary><ol>{cols.map((c) => <li key={c.key}>{c.label}{c.field.required && !c.key.startsWith('fu') ? ' *' : ''} <small>— {c.field.hint}</small></li>)}</ol></details>
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setStep(1)}><ArrowLeft size={15} /> Columns</button><span style={{ flex: 1 }} /><button type="button" className="button primary" onClick={() => { setErr(''); setStep(3) }}>I have filled it — upload <ArrowRight size={15} /></button></div>
        </>
      )}

      {step === 3 && (
        <>
          <label className="bu-file">
            <FileUp size={22} />
            <span>{file ? <><strong>{file.name}</strong> · {Math.max(1, Math.round(file.size / 1024))} KB</> : 'Choose the filled-in sheet (.xlsx or .csv)'}</span>
            <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setReport(null); setErr('') }} />
          </label>
          <p className="section-hint">“Check file” tries every row and shows the problems without saving anything. Fix them in the sheet and check again, or upload: good rows are saved, rows with problems are left out.</p>
          {report && (
            <div className={`bu-report ${report.rejects.length ? 'warn' : 'good'}`}>
              <strong>{report.checkOnly ? 'Checked — nothing saved yet' : 'Uploaded'}</strong>
              <div className="table-summary">
                <div><strong>{report.total}</strong><span>Rows read</span></div>
                <div><strong className="text-green">{report.created}</strong><span>{report.checkOnly ? 'Ready to upload' : 'Uploaded'}</span></div>
                <div><strong>{report.skipped}</strong><span>Already there (skipped)</span></div>
                <div><strong className={report.rejects.length ? 'text-red' : ''}>{report.rejects.length}</strong><span>With problems</span></div>
                {report.followUps > 0 && <div><strong>{report.followUps}</strong><span>Follow-ups</span></div>}
              </div>
              {report.ignored.length > 0 && <p className="section-hint">Columns not known, left out: {report.ignored.join(', ')}</p>}
              {report.rejects.length > 0 && <>
                <div className="table-scroll" style={{ maxHeight: 260 }}><table style={{ minWidth: 0 }}>
                  <thead><tr><th>Line</th><th>Name</th><th>Problem</th></tr></thead>
                  <tbody>{report.rejects.slice(0, 300).map((x) => <tr key={x.line}><td>{x.line}</td><td>{x.name || '—'}</td><td className="text-red">{x.reason}</td></tr>)}</tbody>
                </table></div>
                <button type="button" className="filter-button" style={{ marginTop: 8, justifySelf: 'start' }} onClick={problemsCsv}><Download size={14} /> Download the problems</button>
              </>}
            </div>
          )}
          <Err msg={err} />
          <div className="modal-actions">
            <button type="button" className="button secondary" onClick={() => setStep(2)}><ArrowLeft size={15} /> Sample</button>
            <span style={{ flex: 1 }} />
            <button type="button" className="button secondary" disabled={!file || !!busy} onClick={() => send(true)}>{busy === 'check' ? 'Checking…' : 'Check file'}</button>
            {report?.checkOnly && report.created > 0 && <button type="button" className="button primary" disabled={!!busy} onClick={() => send(false)}>{busy === 'upload' ? 'Uploading…' : `Upload ${report.created} row${report.created === 1 ? '' : 's'}`}</button>}
            {report && !report.checkOnly && <button type="button" className="button primary" onClick={onClose}>Done</button>}
          </div>
        </>
      )}
    </Modal>
  )
}
