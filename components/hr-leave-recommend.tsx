'use client'
// My HR: the leaves of one's branch waiting for one's word as a role of the leave chain (Counselor, Academic Manager…).
// Allow, or not allow with a reason; HR decides after everyone has allowed. The word can be changed while it waits.
import { useState, useTransition } from 'react'
import { Check, Inbox, X } from 'lucide-react'
import { recommendLeaveAction } from '@/app/hr-leave-actions'
import { Err } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { ToRecommend } from '@/modules/hr/leaves'

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const dates = (r: ToRecommend) => (r.halfDay ? `${day(r.fromDay)} (half day)` : r.fromDay === r.toDay ? day(r.fromDay) : `${day(r.fromDay)} – ${day(r.toDay)}`)

export function LeaveRecommendCard({ rows }: { rows: ToRecommend[] }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [note, setNote] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  if (!rows.length) return null
  const waiting = rows.filter((r) => !r.myDecision).length
  const say = (r: ToRecommend, allow: boolean) => start(async () => {
    setErr('')
    const key = `${r.leaveId}|${r.role}`
    const res = await recommendLeaveAction({ leaveId: r.leaveId, role: r.role, allow, note: note[key] ?? '' })
    if (!res.ok) return setErr(res.error)
    notify(allow ? `You allowed ${r.name}’s leave` : `You did not allow ${r.name}’s leave`); router.refresh()
  })
  return (
    <div className="panel table-panel" style={{ border: waiting ? '1px solid #f59e0b' : undefined }}>
      <div className="panel-header"><div><h2 style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Inbox size={17} /> Leave requests waiting for your word{waiting ? <small className="text-amber"> · {waiting} new</small> : null}</h2>
        <span>As {[...new Set(rows.map((r) => r.roleName))].join(' / ')} of the branch: allow or not (with a reason). HR decides after everyone in the chain has allowed; the employee sees only HR’s decision.</span></div></div>
      <div className="table-scroll"><table>
        <thead><tr><th>Employee</th><th>Dates</th><th>Kind</th><th>Reason</th><th>Your word</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>{rows.map((r) => {
          const key = `${r.leaveId}|${r.role}`
          return (
            <tr key={key}>
              <td><strong>{r.name}</strong><small>{[r.empCode, r.designation].filter(Boolean).join(' · ')}</small></td>
              <td>{dates(r)}<small>{r.days} day{r.days === 1 ? '' : 's'}</small></td>
              <td>{r.typeName}</td>
              <td className="cal-remark" style={{ maxWidth: 240 }}>{r.reason}</td>
              <td>{r.myDecision ? <span className={r.myDecision === 'allow' ? 'text-green' : 'text-red'}>{r.myDecision === 'allow' ? 'Allowed' : 'Not allowed'}{r.myNote && <small>“{r.myNote}”</small>}</span> : <span className="text-amber">Waiting for you</span>}
                <input style={{ marginTop: 4, width: '100%' }} maxLength={500} placeholder={r.myDecision ? 'Change with a note' : 'Note (needed for not allow)'} value={note[key] ?? ''} onChange={(e) => setNote({ ...note, [key]: e.target.value })} /></td>
              <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="button primary" style={{ padding: '4px 10px' }} disabled={busy || r.myDecision === 'allow'} onClick={() => say(r, true)}><Check size={14} /> Allow</button>
                <button type="button" className="filter-button" disabled={busy} onClick={() => say(r, false)}><X size={14} /> Not allow</button>
              </div></td>
            </tr>
          )
        })}</tbody>
      </table></div>
      <Err msg={err} />
    </div>
  )
}
