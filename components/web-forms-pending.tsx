'use client'
// On the Leads page, for whoever has the Website leads tick: the website forms that did not become a lead (no branch
// could be told from the website or the place, no valid mobile number, or making the lead failed). They are on Web Leads;
// here they are shown too, so Leads has every website lead. Open shows the form, with Send to a branch, Edit and Delete
// as on Web Leads (modules/web-leads/service.ts, state 'notlead').
import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { ChevronDown, ChevronRight, Eye, Globe } from 'lucide-react'
import { assignWebLeadAction, listWebLeadsAction } from '@/app/actions'
import { DeleteModal, EditModal, ViewModal } from '@/components/web-leads-panel'
import { isMobile } from '@/modules/people/phone'
import { dateFormat } from '@/lib/date-format'
import type { WebLeadRow } from '@/modules/web-leads/service'

type Branch = { id: string; code: string; name: string }
/** Why a website form is not a lead, in a few words (the full reason is on hover / in Open). */
const whyNotLead = (r: WebLeadRow) => !r.branchId ? 'No branch yet' : !isMobile(r.phone) ? 'No valid mobile' : r.problem ? 'Could not be made a lead' : 'Not sent yet'
const fmtDMH = dateFormat({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const fmtTime = (iso: string) => fmtDMH(new Date(iso))

export function WebFormsNotLead({ branches, canAssign, canEdit, canDelete, canOpenLead, notify }: {
  branches: Branch[]; canAssign: boolean; canEdit: boolean; canDelete: boolean; canOpenLead: boolean; notify: (m: string) => void
}) {
  const [data, setData] = useState<{ rows: WebLeadRow[]; total: number } | null>(null)
  const [shut, setShut] = useState(false)
  const [open, setOpen] = useState<{ row: WebLeadRow; mode: 'view' | 'edit' | 'delete' } | null>(null)
  const [pick, setPick] = useState<Record<string, string>>({})
  const [pending, start] = useTransition()
  const load = () => listWebLeadsAction({ state: 'notlead', size: 100 }).then((r) => { if (r.ok) setData({ rows: r.data!.rows, total: r.data!.total }) }).catch(() => {})
  useEffect(() => { load() }, [])

  const send = (r: WebLeadRow) => start(async () => {
    const branchId = pick[r.id]
    if (!branchId) return notify('Choose the branch first')
    const res = await assignWebLeadAction(r.id, branchId).catch(() => null)
    if (!res) return notify('Could not send it. Check the connection and try again.')
    const to = branches.find((b) => b.id === branchId)?.name ?? 'the branch'
    if (res.ok) setOpen(null)
    notify(!res.ok ? res.error : res.data?.problem ? `${r.name} sent to ${to}, but: ${res.data.problem}` : res.data?.existing ? `${r.name} is already a lead in ${to}: the form was added to it` : `${r.name} is now a lead in ${to} — refresh to see it in the list`)
    load()
  })

  if (!data?.total) return null
  return (
    <div className="panel table-panel" style={{ marginBottom: 16, borderLeft: '3px solid #f59e0b' }}>
      <button type="button" className="filter-button" style={{ width: '100%', justifyContent: 'flex-start', gap: 8, padding: '10px 14px', border: 0, background: 'transparent' }} onClick={() => setShut(!shut)} aria-expanded={!shut}>
        {shut ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
        <Globe size={15} /> <strong>Website forms not a lead yet · {data.total}</strong>
        <small style={{ marginLeft: 'auto', color: '#8b98aa' }}>From Web Leads — open one to send it to a branch or correct the number</small>
      </button>
      {!shut && (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Received</th><th>Name</th><th>Course</th><th>Website</th><th>Branch</th><th>Why not a lead</th><th /></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td>{fmtTime(r.submittedAt)}</td>
                  <td><strong>{r.name}</strong><small>{r.phone ?? 'no phone'}</small></td>
                  <td>{r.course ?? '—'}</td>
                  <td><span className="wl-site" title={r.sourceUrl ?? r.siteHost}><Globe size={12} /> {r.siteHost}</span></td>
                  <td>{r.branchName ?? '—'}</td>
                  <td><span className="status-badge status-amber" title={r.problem ?? ''}><span className="status-dot" />{whyNotLead(r)}</span></td>
                  <td><button type="button" className="filter-button icon-only" title="Open: send to a branch, edit or delete" aria-label={`Open ${r.name}`} onClick={() => setOpen({ row: r, mode: 'view' })}><Eye size={15} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.total > data.rows.length && <p className="section-hint" style={{ padding: '8px 14px' }}>Showing the newest {data.rows.length} of {data.total}. <Link href="/web-leads">See all on Web Leads</Link> (filter “Not made a lead”).</p>}
          {data.rows.some((r) => !isMobile(r.phone)) && <p className="section-hint" style={{ padding: '0 14px 10px' }}>A form without a valid mobile number becomes a lead once the number is corrected (Open → Edit).</p>}
        </div>
      )}
      {open?.mode === 'view' && (
        <ViewModal r={open.row} branches={branches} canAssign={canAssign} canEdit={canEdit} canDelete={canDelete} canOpenLead={canOpenLead}
          pick={pick[open.row.id] ?? ''} setPick={(v) => setPick({ ...pick, [open.row.id]: v })} sending={pending} onSend={() => send(open.row)}
          onEdit={() => setOpen({ row: open.row, mode: 'edit' })} onDelete={() => setOpen({ row: open.row, mode: 'delete' })} onClose={() => setOpen(null)} />
      )}
      {open?.mode === 'edit' && <EditModal r={open.row} notify={notify} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load() }} />}
      {open?.mode === 'delete' && <DeleteModal r={open.row} notify={notify} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load() }} />}
    </div>
  )
}
