'use client'
// The bulk actions of each list, shown in the bar above its table when rows are ticked. Every action runs the same
// service as the single-row one, row by row (app/bulk-actions.ts); rows a rule stops are skipped and named.
import { useState } from 'react'
import { RefreshCw, Trash2, UserCheck, UserX } from 'lucide-react'
import { BulkBar, BulkConfirm } from '@/components/bulk-bar'
import { ExportButton, useCanExport } from '@/components/export-button'
import { bulkMessage, type BulkOutcome, type Selection } from '@/components/use-selection'
import { bulkCompleteRegistrationsAction, bulkDeleteRegistrationsAction, bulkLeadStatusAction, bulkRegistrationStatusAction, bulkUserActiveAction } from '@/app/bulk-actions'
import type { ActionResult } from '@/app/actions'
import type { ListQuery } from '@/lib/list-query'
import { REG_STATUS_LABEL } from '@/modules/registrations/status'

type Sel = Pick<Selection, 'ids' | 'count' | 'clear'>
type Run = (ids: string[], reason: string) => Promise<ActionResult<BulkOutcome>>
/** Says what happened, unticks, and lets the list reload. Returns the error to show in the confirm, if any. */
async function finish(res: ActionResult<BulkOutcome>, verb: string, label: (id: string) => string, sel: Sel, notify: (m: string) => void, onDone: () => void) {
  if (!res.ok) return res.error
  notify(bulkMessage(res.data!, verb, label))
  sel.clear()
  onDone()
}

/** Whether a list offers boxes at all: only to someone with at least one bulk action on it. */
export function useBulkAllowed(exportList: string | undefined, ...others: boolean[]) {
  const canExport = useCanExport(exportList ?? '')
  return (!!exportList && canExport) || others.some(Boolean)
}

/** A list whose bulk actions are Export selected and (when allowed) Delete. */
export function SimpleBulk({ sel, noun, exportList, query, del, label, notify, onDone }: {
  sel: Sel; noun: string; exportList?: string; query?: ListQuery
  /** delete to the Recycle Bin: the text of the confirm and the bulk action; `reason`: one reason is asked for all */
  del?: { text: string; run: Run; reason?: boolean }
  label: (id: string) => string; notify: (m: string) => void; onDone: () => void
}) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <BulkBar sel={sel} noun={`${noun} ticked`}>
        {exportList && <ExportButton list={exportList} query={query} ids={sel.ids} label="Export selected" />}
        {del && <button type="button" className="filter-button danger" onClick={() => setAsking(true)}><Trash2 size={14} /> Delete</button>}
      </BulkBar>
      {asking && del && <BulkConfirm title={`Delete ${sel.count} ${noun}?`} danger confirmLabel={`Delete ${sel.count}`} reason={del.reason ? 'required' : undefined} reasonLabel="Why are they being deleted?"
        text={del.text} onClose={() => setAsking(false)}
        onConfirm={async (why) => { const err = await finish(await del.run(sel.ids, why), 'deleted', label, sel, notify, onDone); if (!err) setAsking(false); return err }} />}
    </>
  )
}

/** Registrations: Export selected, Update status (each row only where its own rules allow), Delete. */
export function RegistrationsBulk({ sel, query, canExport, canStatus, canComplete, canDelete, label, notify, onDone }: {
  sel: Sel; query: ListQuery; canExport: boolean; canStatus: boolean; canComplete: boolean; canDelete: boolean
  label: (id: string) => string; notify: (m: string) => void; onDone: () => void
}) {
  const [asking, setAsking] = useState<'status' | 'delete' | null>(null)
  const [to, setTo] = useState<'active' | 'on_hold' | 'discontinued' | 'completed'>('on_hold')
  return (
    <>
      <BulkBar sel={sel} noun={sel.count === 1 ? 'registration ticked' : 'registrations ticked'}>
        {canExport && <ExportButton list="registrations" query={query} ids={sel.ids} label="Export selected" />}
        {canStatus && <button type="button" className="filter-button" onClick={() => setAsking('status')}><RefreshCw size={14} /> Update status</button>}
        {canDelete && <button type="button" className="filter-button danger" onClick={() => setAsking('delete')}><Trash2 size={14} /> Delete</button>}
      </BulkBar>
      {asking === 'status' && (
        <BulkConfirm title={`Update ${sel.count} registration${sel.count === 1 ? '' : 's'}`} confirmLabel="Update status" reason={to === 'active' ? 'optional' : 'required'}
          text={to === 'completed'
            ? 'Only active and on hold registrations are marked completed; the others are skipped and named afterwards. They are completed even if topics or certificates are still missing: what is missing is kept in each one’s history with your reason.'
            : 'Each registration moves only where its own status allows (a completed or transferred one does not change, and making a discontinued student active again needs “Re-activate”). Those are skipped and named afterwards.'}
          onClose={() => setAsking(null)}
          onConfirm={async (note) => { const err = await finish(to === 'completed' ? await bulkCompleteRegistrationsAction(sel.ids, note) : await bulkRegistrationStatusAction(sel.ids, to, note || null), `moved to ${REG_STATUS_LABEL[to]}`, label, sel, notify, onDone); if (!err) setAsking(null); return err }}>
          <div className="form-grid" style={{ marginTop: 12 }}><label>New status<select value={to} onChange={(e) => setTo(e.target.value as typeof to)}>
            {(['active', 'on_hold', 'discontinued', ...(canComplete ? ['completed' as const] : [])] as const).map((s) => <option key={s} value={s}>{s === 'completed' ? 'Completed (mark course completed)' : REG_STATUS_LABEL[s]}</option>)}
          </select></label></div>
        </BulkConfirm>
      )}
      {asking === 'delete' && (
        <BulkConfirm title={`Delete ${sel.count} registration${sel.count === 1 ? '' : 's'}?`} danger confirmLabel={`Delete ${sel.count}`} reason="required" reasonLabel="Why are they being deleted?"
          text="Each registration and all its payments are removed from every list and every collection figure at once; a certificate issued for one is revoked. They stay 30 days in the Recycle Bin (head office can restore them, their payments stay cancelled), then they are deleted for good with their payments and receipts."
          onClose={() => setAsking(null)}
          onConfirm={async (why) => { const err = await finish(await bulkDeleteRegistrationsAction(sel.ids, why), 'deleted', label, sel, notify, onDone); if (!err) setAsking(null); return err }} />
      )}
    </>
  )
}

const LEAD_STATUS = { contacted: 'Contacted', demo: 'Demo', dead: 'Dead lead' } as const
/** Leads and enquiries: Export selected, Change status (the ones that need nothing more), Delete (leads). */
/** The registered ones among ticked leads (Delete asks before): their numbers, and may the person delete registrations. */
export type LeadRegCheck = (ids: string[]) => Promise<ActionResult<{ canDeleteRegistrations: boolean; leads: { id: string; enquiryNo: string; regs: { id: string; regNo: string }[] }[] }>>

export function LeadsBulk({ sel, exportList, query, canStatus, del, label, notify, onDone }: {
  sel: Sel; exportList?: string; query: ListQuery; canStatus: boolean; del?: { text: string; run: Run; check?: LeadRegCheck }
  label: (id: string) => string; notify: (m: string) => void; onDone: () => void
}) {
  const [asking, setAsking] = useState<'status' | 'delete' | null>(null)
  // registered leads among the ticked ones (asked before Delete)
  const [regInfo, setRegInfo] = useState<{ can: boolean; leads: { enquiryNo: string; regs: string[] }[] } | null>(null)
  const askDelete = async () => {
    setRegInfo(null)
    if (del?.check) {
      const r = await del.check(sel.ids)
      if (r.ok) setRegInfo({ can: r.data!.canDeleteRegistrations, leads: r.data!.leads.map((l) => ({ enquiryNo: l.enquiryNo, regs: l.regs.map((x) => x.regNo) })) })
    }
    setAsking('delete')
  }
  const registered = regInfo?.leads ?? []
  const withRegs = registered.length > 0 && !!regInfo?.can
  const [to, setTo] = useState<keyof typeof LEAD_STATUS>('contacted')
  return (
    <>
      <BulkBar sel={sel} noun={sel.count === 1 ? 'lead ticked' : 'leads ticked'}>
        {exportList && <ExportButton list={exportList} query={query} ids={sel.ids} label="Export selected" />}
        {canStatus && <button type="button" className="filter-button" onClick={() => setAsking('status')}><RefreshCw size={14} /> Change status</button>}
        {del && <button type="button" className="filter-button danger" onClick={() => void askDelete()}><Trash2 size={14} /> Delete</button>}
      </BulkBar>
      {asking === 'status' && (
        <BulkConfirm title={`Change the status of ${sel.count} lead${sel.count === 1 ? '' : 's'}`} confirmLabel="Change status" reason="optional"
          text="Each lead moves only where its own status allows; the others are skipped and named afterwards. Follow-up (needs a date), Not joined (needs a reason) and Joined (by registering) are set one lead at a time."
          onClose={() => setAsking(null)}
          onConfirm={async (note) => { const err = await finish(await bulkLeadStatusAction(sel.ids, to, note || null), `moved to ${LEAD_STATUS[to]}`, label, sel, notify, onDone); if (!err) setAsking(null); return err }}>
          <div className="form-grid" style={{ marginTop: 12 }}><label>New status<select value={to} onChange={(e) => setTo(e.target.value as typeof to)}>
            {(Object.keys(LEAD_STATUS) as (keyof typeof LEAD_STATUS)[]).map((s) => <option key={s} value={s}>{LEAD_STATUS[s]}</option>)}
          </select></label></div>
        </BulkConfirm>
      )}
      {asking === 'delete' && del && (
        <BulkConfirm title={`Delete ${sel.count} lead${sel.count === 1 ? '' : 's'}?`} danger confirmLabel={withRegs ? `Delete ${sel.count} (and ${registered.length} registration${registered.length === 1 ? '' : 's'})` : `Delete ${sel.count}`}
          reason={withRegs ? 'required' : undefined} reasonLabel="Why are the registrations being deleted?"
          text={registered.length ? <>
            {registered.length} of them {registered.length === 1 ? 'is' : 'are'} registered: {registered.map((l) => `${l.enquiryNo} → ${l.regs.join(', ')}`).join(' · ')}.{' '}
            {withRegs
              ? 'Their registrations are deleted with them: payments cancelled (receipts show CANCELLED), a certificate issued revoked, all kept 30 days in the Recycle Bin.'
              : 'They are skipped: deleting a registration needs “Registrations → Delete” (head office).'}
            {' '}The others are removed from every list and report (30 days in the Recycle Bin).
          </> : del.text} onClose={() => setAsking(null)}
          onConfirm={async (reason) => { const err = await finish(await del.run(sel.ids, withRegs ? reason : ''), 'deleted', label, sel, notify, onDone); if (!err) setAsking(null); return err }} />
      )}
    </>
  )
}

/** Staff logins: Export selected, Switch off / on, Delete. */
export function UsersBulk({ sel, canExport, canStatus, del, label, notify, onDone }: {
  sel: Sel; canExport: boolean; canStatus: boolean; del?: Run
  label: (id: string) => string; notify: (m: string) => void; onDone: () => void
}) {
  const [asking, setAsking] = useState<'off' | 'on' | 'delete' | null>(null)
  return (
    <>
      <BulkBar sel={sel} noun={sel.count === 1 ? 'login ticked' : 'logins ticked'}>
        {canExport && <ExportButton list="staff" ids={sel.ids} label="Export selected" />}
        {canStatus && <button type="button" className="filter-button" onClick={() => setAsking('off')}><UserX size={14} /> Switch off</button>}
        {canStatus && <button type="button" className="filter-button" onClick={() => setAsking('on')}><UserCheck size={14} /> Switch on</button>}
        {del && <button type="button" className="filter-button danger" onClick={() => setAsking('delete')}><Trash2 size={14} /> Delete</button>}
      </BulkBar>
      {(asking === 'off' || asking === 'on') && (
        <BulkConfirm title={`Switch ${asking} ${sel.count} login${sel.count === 1 ? '' : 's'}?`} confirmLabel={`Switch ${asking}`}
          text={asking === 'off' ? 'They can no longer sign in until switched on again. Your own login, and logins you may not change, are skipped.' : 'They can sign in again with their password.'}
          onClose={() => setAsking(null)}
          onConfirm={async () => { const err = await finish(await bulkUserActiveAction(sel.ids, asking === 'on'), `switched ${asking}`, label, sel, notify, onDone); if (!err) setAsking(null); return err }} />
      )}
      {asking === 'delete' && del && (
        <BulkConfirm title={`Delete ${sel.count} login${sel.count === 1 ? '' : 's'}?`} danger confirmLabel={`Delete ${sel.count}`}
          text="They stop working at once and wait 30 days in the Recycle Bin. Your own login, head-office logins (unless you are head office) and logins you may not change are skipped."
          onClose={() => setAsking(null)}
          onConfirm={async () => { const err = await finish(await del(sel.ids, ''), 'deleted', label, sel, notify, onDone); if (!err) setAsking(null); return err }} />
      )}
    </>
  )
}
