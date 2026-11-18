'use client'
// The RM team on the Random calls and Leads lists: when a record goes there by itself (with Hold), that it went, and
// the "Transfer to RM" button at the top (send some now). The rules: modules/leads/rm.ts.
import { useState, useTransition } from 'react'
import { Clock, PauseCircle, Send, UsersRound } from 'lucide-react'
import { holdLeadAction, transferToRmAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import type { RmState } from '@/modules/leads/rm'

type Kind = 'call' | 'enquiry'
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

/** Under the status: "To RM team on 21 Nov, 12:00" (and Hold), or "With RM team". Nothing when it never goes by itself. */
export function RmChip({ kind, id, name, rm, canHold, notify }: { kind: Kind; id: string; name: string; rm?: RmState | null; canHold: boolean; notify: (m: string) => void }) {
  const [holding, setHolding] = useState(false)
  if (!rm) return null
  if (rm.rmAt) return <small className="status-badge status-slate" title={`Went to the RM team on ${when(rm.rmAt)}. See Transferred Leads (ask for it back there).`} style={{ display: 'inline-flex', gap: 4, marginTop: 4 }}><UsersRound size={11} /> With RM team</small>
  if (!rm.dueAt) return null
  const soon = new Date(rm.dueAt).getTime() - Date.now() < 24 * 3600_000
  return (
    <>
      <small className={soon ? 'text-red' : 'text-amber'} title={`Not closed (registered or dead) by then, it goes to the RM team by itself.${rm.holds ? ` Held ${rm.holds} time${rm.holds > 1 ? 's' : ''}.` : ''}`} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <Clock size={11} /> To RM {when(rm.dueAt)}
        {canHold && rm.canHold && <button type="button" className="filter-button" style={{ height: 22, padding: '0 8px', fontSize: 11 }} title="Keep it with you a few more days (twice at most)" onClick={() => setHolding(true)}><PauseCircle size={11} /> Hold</button>}
      </small>
      {holding && <HoldModal kind={kind} id={id} name={name} onClose={() => setHolding(false)} onDone={(m) => { setHolding(false); notify(m) }} />}
    </>
  )
}

function HoldModal({ kind, id, name, onClose, onDone }: { kind: Kind; id: string; name: string; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Hold — ${name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await holdLeadAction({ kind, id, note }); if (!r.ok) return setError(r.error); onDone(`${name} held${r.data?.until ? `: goes to the RM team on ${when(r.data.until)} if not closed` : ''}`) }) }}>
        <p className="section-hint" style={{ margin: '-8px 0 14px' }}>It stays with you a few more days (Settings → Rules). It can be held twice; after that it goes to the RM team.</p>
        <label className="full-label" style={{ marginTop: 0 }}>Why are you keeping it?<span className="required-mark">*</span><textarea required minLength={3} maxLength={1000} value={note} autoFocus onChange={(e) => setNote(e.target.value)} placeholder="e.g. Will visit on Saturday with parents" /></label>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Hold'}</button></div>
      </form>
    </Modal>
  )
}

/** The button at the top of Random calls / Leads: send some to the RM team now (with why). */
export function TransferToRmButton({ kind, rows, notify }: { kind: Kind; rows: { id: string; name: string; sub?: string | null; rm?: RmState | null }[]; notify: (m: string) => void }) {
  const [open, setOpen] = useState(false)
  const can = rows.filter((r) => r.rm && !r.rm.rmAt && r.rm.dueAt)
  return (
    <>
      <button type="button" className="button secondary" onClick={() => setOpen(true)}
        title={'Transfer to RM team: send leads you cannot close to the RM team (the telecaller head), who gives them to telecallers. Leads not registered or marked dead go there by themselves at 12:00 on day 4 (Hold keeps one a few more days).'}>
        <Send size={16} /> Transfer to RM
      </button>
      {open && <TransferModal kind={kind} rows={can} onClose={() => setOpen(false)} onDone={(m) => { setOpen(false); notify(m) }} />}
    </>
  )
}

function TransferModal({ kind, rows, onClose, onDone }: { kind: Kind; rows: { id: string; name: string; sub?: string | null; rm?: RmState | null }[]; onClose: () => void; onDone: (m: string) => void }) {
  const [picked, setPicked] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const all = rows.length > 0 && picked.length === rows.length
  return (
    <Modal title="Transfer to RM team" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (!picked.length) return setError('Tick at least one'); start(async () => { const r = await transferToRmAction({ items: picked.map((id) => ({ kind, id })), note }); if (!r.ok) return setError(r.error); onDone(`${r.data?.moved ?? 0} sent to the RM team`) }) }}>
        <p className="section-hint" style={{ margin: '-8px 0 14px' }}>The RM team (who hands leads to telecallers) gets them now and gives them to a telecaller. You can ask for one back later under Transferred Leads. Shown: the {kind === 'call' ? 'random calls' : 'leads'} on this page still with you.</p>
        {rows.length === 0 ? <p className="section-hint">Nothing on this page can be sent (already with the RM team, handed out, registered or dead). Search or change the page to find others.</p> : (
          <div style={{ maxHeight: 260, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 10, padding: 8 }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700 }}><input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : rows.map((r) => r.id))} /> All ({rows.length})</label>
            {rows.map((r) => (
              <label key={r.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400, marginTop: 6 }}>
                <input type="checkbox" checked={picked.includes(r.id)} onChange={() => setPicked((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id]))} />
                <span><strong>{r.name}</strong>{r.sub ? ` · ${r.sub}` : ''}{r.rm?.dueAt ? <small style={{ display: 'block' }}>Would go by itself {when(r.rm.dueAt)}</small> : null}</span>
              </label>
            ))}
          </div>
        )}
        <label className="full-label">Why does it go to the RM team?<span className="required-mark">*</span><textarea required minLength={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Not answering for 3 days" /></label>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending || !rows.length}>{pending ? 'Sending…' : `Send ${picked.length || ''} to RM team`}</button></div>
      </form>
    </Modal>
  )
}
