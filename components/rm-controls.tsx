'use client'
// The RM team on the Random calls and Leads lists: when a record goes there by itself (with Hold), that it went, and
// the "Transfer to RM" button at the top (send some now). The rules: modules/leads/rm.ts.
import { useState, useTransition } from 'react'
import { Clock, LifeBuoy, PauseCircle, Send, Siren, UsersRound } from 'lucide-react'
import { holdLeadAction, raiseInternalTicketAction, transferToRmAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import type { RmState } from '@/modules/leads/rm'

type Kind = 'call' | 'enquiry'
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

/** Under the status: "To RM team on 21 Nov, 12:00", or "With RM team" (info only: Hold, Transfer to RM and Urgent
 * support are in the View pop-up, LeadSupport below). Nothing when it never goes by itself. */
export function RmChip({ rm }: { kind?: Kind; id?: string; name?: string; rm?: RmState | null; canHold?: boolean; notify?: (m: string) => void }) {
  if (!rm) return null
  if (rm.rmAt) return <small className="status-badge status-slate" title={`Went to the RM team on ${when(rm.rmAt)}. See Transferred Leads (ask for it back there).`} style={{ display: 'inline-flex', gap: 4, marginTop: 4 }}><UsersRound size={11} /> With RM team</small>
  if (!rm.dueAt) return null
  const soon = new Date(rm.dueAt).getTime() - Date.now() < 24 * 3600_000
  return (
    <small className={soon ? 'text-red' : 'text-amber'} style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'help' }}
      title={`Not registered or marked dead by then, it goes to the RM team (telecaller head) by itself.${rm.holds ? ` Held ${rm.holds} time${rm.holds > 1 ? 's' : ''}.` : ''} Open View (eye) to Hold it, send it to the RM team now, or ask for urgent support.`}>
      <Clock size={11} /> To RM {when(rm.dueAt)}{rm.holds ? <PauseCircle size={11} aria-label={`Held ${rm.holds} times`} /> : null}
    </small>
  )
}

/**
 * In the View pop-up of a lead / random call: "Need support?" — keep it a few more days (Hold), send it to the RM team
 * now (Transfer to RM), or raise an urgent ticket to the branch manager about it (Urgent support). Each asks why.
 */
export function LeadSupport({ kind, id, name, refNo, rm, canAct, notify, onDone }: {
  kind: Kind; id: string; name: string; refNo?: string | null; rm?: RmState | null; canAct: boolean; notify: (m: string) => void; onDone?: () => void
}) {
  const [mode, setMode] = useState<'hold' | 'rm' | 'urgent' | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const withRm = !!rm?.rmAt
  const canHold = canAct && !!rm && !withRm && !!rm.dueAt && rm.canHold
  const canRm = canAct && !!rm && !withRm && !!rm.dueAt
  const status = !rm ? null : withRm ? `With the RM team since ${when(rm.rmAt!)}` : rm.dueAt ? `Goes to the RM team by itself on ${when(rm.dueAt)}${rm.holds ? ` · held ${rm.holds} time${rm.holds > 1 ? 's' : ''}` : ''}` : null
  const pick = (m: typeof mode) => { setMode(mode === m ? null : m); setNote(''); setError('') }
  const label = { hold: 'Hold', rm: 'Send to RM team', urgent: 'Raise urgent ticket' } as const
  const ask = { hold: 'Why are you keeping it?', rm: 'Why does it go to the RM team?', urgent: 'What help do you need, urgently?' } as const
  const hint = {
    hold: 'It stays with you a few more days (Settings → Rules). It can be held twice; after that it goes to the RM team.',
    rm: 'The RM team (telecaller head) gets it now and gives it to a telecaller. You can ask for it back under Transferred Leads.',
    urgent: 'An urgent ticket (answer due in 4 hours) goes to your branch manager, naming this lead. Follow it in My Tickets.',
  } as const
  const submit = () => start(async () => {
    setError('')
    if (note.trim().length < 3) return setError('Write a few words')
    if (mode === 'hold') {
      const r = await holdLeadAction({ kind, id, note }); if (!r.ok) return setError(r.error)
      notify(`${name} held${r.data?.until ? `: goes to the RM team on ${when(r.data.until)} if not closed` : ''}`)
    } else if (mode === 'rm') {
      const r = await transferToRmAction({ items: [{ kind, id }], note }); if (!r.ok) return setError(r.error)
      notify(r.data?.moved ? `${name} sent to the RM team` : `${name} could not be sent (already with the RM team, handed out, registered or dead)`)
    } else if (mode === 'urgent') {
      const r = await raiseInternalTicketAction({ category: 'admissions', priority: 'urgent', toHeadOffice: false, subject: `Urgent: help with ${kind === 'call' ? 'call' : 'lead'} ${name}${refNo ? ` (${refNo})` : ''}`.slice(0, 150), body: note })
      if (!r.ok) return setError(r.error)
      notify(`Urgent ticket ${r.data?.ticketNo ?? ''} sent to your branch manager`)
    }
    setMode(null); setNote(''); onDone?.()
  })
  if (!canAct && !status) return null
  return (
    <div className="lead-support">
      <div className="lead-support-head"><LifeBuoy size={15} /><strong>Need support?</strong>{status && <small className={withRm ? '' : 'text-amber'}>{status}</small>}</div>
      {canAct && (
        <div className="lead-support-actions">
          {canHold && <button type="button" className={`filter-button${mode === 'hold' ? ' on' : ''}`} onClick={() => pick('hold')} title="Keep it with you a few more days (twice at most)"><PauseCircle size={14} /> Hold</button>}
          {canRm && <button type="button" className={`filter-button${mode === 'rm' ? ' on' : ''}`} onClick={() => pick('rm')} title="Send it to the RM team now"><Send size={14} /> Transfer to RM</button>}
          <button type="button" className={`filter-button danger-soft${mode === 'urgent' ? ' on' : ''}`} onClick={() => pick('urgent')} title="Raise an urgent ticket to your branch manager about this lead"><Siren size={14} /> Urgent support</button>
          {!canHold && !!rm?.dueAt && !withRm && <small className="section-hint">Already held twice: it can no longer be held.</small>}
        </div>
      )}
      {mode && (
        <div className="lead-support-form">
          <p className="section-hint">{hint[mode]}</p>
          <label className="full-label" style={{ marginTop: 0 }}>{ask[mode]}<span className="required-mark">*</span>
            <textarea rows={2} maxLength={1000} value={note} autoFocus onChange={(e) => setNote(e.target.value)} placeholder={mode === 'hold' ? 'e.g. Will visit on Saturday with parents' : mode === 'rm' ? 'e.g. Not answering for 3 days' : 'e.g. Parent wants to talk to the manager about the fee today'} /></label>
          <Err msg={error} />
          <div className="lead-support-btns"><button type="button" className="button secondary small" onClick={() => setMode(null)}>Cancel</button><button type="button" className="button primary small" disabled={pending} onClick={submit}>{pending ? 'Saving…' : label[mode]}</button></div>
        </div>
      )}
    </div>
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
