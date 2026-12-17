'use client'
// Transferred Leads: what went to the RM team, who has it now, and its whole story. The RM team gives them out and
// answers "give it back"; the counselor it was moved from asks for it back.
import { useEffect, useState, useTransition } from 'react'
import { History, RotateCcw, Search, UserCheck } from 'lucide-react'
import { assignFromRmAction, decideLeadReturnAction, leadHistoryAction, requestLeadBackAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { HistoryItem, TransferredRow } from '@/modules/leads/rm'
import { dateFormat } from '@/lib/date-format'

const fmtDMYHIst = dateFormat({ day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const fmtDM = dateFormat({ day: 'numeric', month: 'short' })

type Person = { id: string; name: string; branch: string | null; open: number }
const when = (iso: string) => fmtDMYHIst(new Date(iso))
const day = (d: string | null) => (d ? fmtDM(new Date(`${d}T00:00:00`)) : '—')
const STATES: [string, string][] = [['all', 'All'], ['pool', 'With RM (not given to a telecaller yet)'], ['given', 'Given to a telecaller'], ['requests', 'Asked back'], ['mine', 'Mine (from me / to me)']]

export function TransferredLeadsPanel({ rows, people, state, q, isRm, me, showBranch }: { rows: TransferredRow[]; people: Person[]; state: string; q: string; isRm: boolean; me: string; showBranch: boolean }) {
  const router = useNavRouter()
  const notifyToast = useNotify()
  const [search, setSearch] = useState(q)
  const [picked, setPicked] = useState<string[]>([])
  const [modal, setModal] = useState<null | { t: 'history' | 'back' | 'decide'; row: TransferredRow } | { t: 'assign'; rows: TransferredRow[] }>(null)
  const go = (p: { state?: string; q?: string }) => {
    const sp = new URLSearchParams(Object.entries({ state: p.state ?? state, q: p.q ?? search }).filter(([k, v]) => v && !(k === 'state' && v === 'all')))
    router.push(`/transferred-leads${sp.size ? `?${sp}` : ''}`)
  }
  useEffect(() => { setPicked([]) }, [rows])
  const key = (r: TransferredRow) => `${r.kind}:${r.id}`
  const pool = rows.filter((r) => !r.registered)
  // the RM user's own: what is with them and not given out yet comes first for them
  const say = (m: string) => { setModal(null); notifyToast(m); router.refresh() }
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Overview / Transferred leads</p><h1>Transferred leads</h1>
          <p className="subheading">Random calls and leads that went to the RM team: by themselves (not registered or marked dead in time) or sent by a counselor. The RM team gives them to telecallers; the counselor can ask for one back. Open History for every call, remark and move.</p></div>
        <div className="heading-actions">{isRm && <button type="button" className="button primary" disabled={!picked.length} title="Give the ticked leads to a telecaller" onClick={() => setModal({ t: 'assign', rows: rows.filter((r) => picked.includes(key(r))) })}><UserCheck size={16} /> Give {picked.length || ''} to…</button>}</div>
      </div>
      <div className="table-summary">
        <div><strong>{rows.length}</strong><span>Shown</span></div>
        <div><strong className="text-amber">{rows.filter((r) => !r.given).length}</strong><span>With RM, not given out yet</span></div>
        <div><strong className="text-red">{rows.filter((r) => r.request).length}</strong><span>Asked back</span></div>
        <div><strong className="text-green">{rows.filter((r) => r.registered).length}</strong><span>Registered</span></div>
      </div>
      <div className="panel table-panel">
        <div className="table-toolbar list-toolbar">
          <form className="table-search" onSubmit={(e) => { e.preventDefault(); go({ q: search }) }}><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone or lead no.…" aria-label="Search" /></form>
          <div className="toolbar-controls">
            <select className={`toolbar-select${state !== 'all' ? ' is-set' : ''}`} value={state} onChange={(e) => go({ state: e.target.value })} aria-label="Show">{STATES.map(([v, l]) => <option key={v} value={v}>Show: {l}</option>)}</select>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr>{isRm && <th><input type="checkbox" aria-label="Tick all" checked={pool.length > 0 && picked.length === pool.length} onChange={() => setPicked(picked.length === pool.length ? [] : pool.map(key))} /></th>}<th>Lead</th><th>Course</th>{showBranch && <th>Branch</th>}<th>Went to RM</th><th>From</th><th>With now</th><th>Status &amp; follow-up</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={key(r)} className={r.request ? 'row-picked' : undefined}>
                  {isRm && <td>{!r.registered && <input type="checkbox" aria-label={`Tick ${r.name}`} checked={picked.includes(key(r))} onChange={() => setPicked((p) => (p.includes(key(r)) ? p.filter((x) => x !== key(r)) : [...p, key(r)]))} />}</td>}
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.phone ?? ''}</span><small>{r.kind === 'call' ? 'Random call' : `Lead ${r.ref ?? ''}`}</small></div></td>
                  <td>{r.course ?? '—'}</td>
                  {showBranch && <td>{r.branch}</td>}
                  <td>{when(r.rmAt)}<small>{r.how === 'auto' ? 'By itself (not closed in time)' : r.how === 'manual' ? 'Sent by the counselor' : ''}</small></td>
                  <td>{r.from ?? '—'}</td>
                  <td>{r.given ? <strong>{r.withName ?? '—'}</strong> : <span className="status-badge status-amber" title="Not given to a telecaller yet"><span className="status-dot" />{r.withName ? `RM: ${r.withName}` : 'RM team (no RM user in the branch)'}</span>}
                    {r.request && <small className="text-red" title={r.request.note ?? ''}>{r.request.by ?? 'Counselor'} asked it back: {r.request.note}</small>}</td>
                  <td>{r.registered ? <span className="status-badge status-green"><span className="status-dot" />Registered</span> : (r.status ?? '—').replace('_', ' ')}{r.nextFollowUp && <small>Next {day(r.nextFollowUp)}</small>}{r.remark && <small className="lead-remark" title={r.remark}>{r.remark}</small>}</td>
                  <td>
                    <div className="row-actions">
                      <button type="button" className="filter-button" title="Everything that happened to it, with remarks" onClick={() => setModal({ t: 'history', row: r })}><History size={13} /> History</button>
                      {isRm && r.request && <button type="button" className="filter-button" onClick={() => setModal({ t: 'decide', row: r })}>Answer request</button>}
                      {!r.registered && r.fromId === me && !r.request && r.withId !== me && <button type="button" className="filter-button" title="Ask the RM team to give it back to you" onClick={() => setModal({ t: 'back', row: r })}><RotateCcw size={13} /> Ask back</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>Nothing here{state !== 'all' || q ? ' for this filter' : ' yet'}.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {modal?.t === 'history' && <HistoryModal row={modal.row} onClose={() => setModal(null)} />}
      {modal?.t === 'back' && <AskBackModal row={modal.row} onClose={() => setModal(null)} onDone={say} />}
      {modal?.t === 'decide' && <DecideModal row={modal.row} onClose={() => setModal(null)} onDone={say} />}
      {modal?.t === 'assign' && <AssignModal rows={modal.rows} people={people} onClose={() => setModal(null)} onDone={(m) => { setPicked([]); say(m) }} />}
    </section>
  )
}

function HistoryModal({ row, onClose }: { row: TransferredRow; onClose: () => void }) {
  const [items, setItems] = useState<HistoryItem[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { leadHistoryAction({ kind: row.kind, id: row.id }).then((r) => (r.ok ? setItems(r.data ?? []) : setError(r.error))) }, [row.kind, row.id])
  return (
    <Modal title={`History — ${row.name}`} onClose={onClose}>
      {!items && !error && <p className="section-hint">Loading…</p>}
      <Err msg={error} />
      {items?.map((h, i) => (
        <div className="detail-note" key={i} style={{ marginTop: 8 }}>
          <span>{when(h.at)}{h.by ? ` · ${h.by}` : ''} · {h.what}</span>
          {h.note ?? '—'}
        </div>
      ))}
      {items && !items.length && <p className="section-hint">Nothing recorded.</p>}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

function NoteForm({ title, hint, label, required, submit, cta, onClose, extra }: { title: string; hint: string; label: string; required: boolean; submit: (note: string) => Promise<{ ok: boolean; error?: string }>; cta: string; onClose: () => void; extra?: React.ReactNode }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await submit(note); if (!r.ok) setError(r.error ?? 'Could not save') }) }}>
        <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{hint}</p>
        {extra}
        <label className="full-label" style={{ marginTop: 0 }}>{label}{required && <span className="required-mark">*</span>}<textarea required={required} minLength={required ? 3 : 0} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : cta}</button></div>
      </form>
    </Modal>
  )
}

function AskBackModal({ row, onClose, onDone }: { row: TransferredRow; onClose: () => void; onDone: (m: string) => void }) {
  return <NoteForm title={`Ask back — ${row.name}`} hint="The RM team gets your request and gives it back to you, or says why not." label="Why do you want it back?" required cta="Send request" onClose={onClose}
    submit={async (note) => { const r = await requestLeadBackAction({ kind: row.kind, id: row.id, note }); if (r.ok) onDone(`Asked the RM team for ${row.name}`); return r }} />
}

function DecideModal({ row, onClose, onDone }: { row: TransferredRow; onClose: () => void; onDone: (m: string) => void }) {
  const [approve, setApprove] = useState(true)
  return <NoteForm title={`Request — ${row.name}`} hint={`${row.request?.by ?? 'The counselor'} asked it back: “${row.request?.note ?? ''}”. Yes gives it to them (it then stays with them).`} label={approve ? 'Remark (optional)' : 'Why not?'} required={!approve} cta={approve ? 'Give it back' : 'Refuse'} onClose={onClose}
    extra={<div className="seg" style={{ marginBottom: 10 }}><button type="button" className={approve ? 'on' : ''} onClick={() => setApprove(true)}>Give it back</button><button type="button" className={!approve ? 'on' : ''} onClick={() => setApprove(false)}>Refuse</button></div>}
    submit={async (note) => { const r = await decideLeadReturnAction({ requestId: row.request!.id, approve, note: note || null }); if (r.ok) onDone(approve ? `${row.name} given back` : 'Request refused'); return r }} />
}

function AssignModal({ rows, people, onClose, onDone }: { rows: TransferredRow[]; people: Person[]; onClose: () => void; onDone: (m: string) => void }) {
  const [userId, setUserId] = useState('')
  const name = people.find((p) => p.id === userId)?.name
  return <NoteForm title={`Give ${rows.length} lead${rows.length === 1 ? '' : 's'} to…`} hint="They become this person's leads (My leads), to call and follow up." label="Remark (optional)" required={false} cta="Give" onClose={onClose}
    extra={<label>Telecaller<span className="required-mark">*</span><select required value={userId} onChange={(e) => setUserId(e.target.value)}><option value="" disabled>Choose who gets them</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.branch ? ` (${p.branch})` : ''} · {p.open} open</option>)}</select></label>}
    submit={async (note) => { const r = await assignFromRmAction({ items: rows.map((x) => ({ kind: x.kind, id: x.id })), userId, note: note || null }); if (r.ok) onDone(`${rows.length} given to ${name}`); return r }} />
}
