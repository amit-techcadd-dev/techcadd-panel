'use client'
// Registration links, on the Registrations page. "Make registration link" (after a confirm) gives a one-time link to
// send to a student; they fill in only their own details. What they send waits here as a registration request: Register
// opens the new-registration form with their details filled in, where the course and the fees are added as usual.
import { useState, useTransition } from 'react'

import { Copy, ExternalLink, Link2, MessageCircle, UserPlus, X } from 'lucide-react'
import { cancelRegLinkAction, createRegLinkAction } from '@/app/actions'
import { DeleteButton } from '@/components/delete-button'
import { Err, Modal } from '@/components/modal'
import { useNotify } from '@/components/panel-shell'
import type { RegLinkRow } from '@/modules/registrations/links'
import { useNavRouter } from '@/components/nav-progress'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—')

export function RegLinksPanel({ rows, canMake, canRegister }: { rows: RegLinkRow[]; canMake: boolean; canRegister: boolean }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [asking, setAsking] = useState(false)
  const [made, setMade] = useState<{ url: string; expiresAt: string } | null>(null)
  const [error, setError] = useState('')
  const [showOpen, setShowOpen] = useState(false)
  const [pending, start] = useTransition()
  const requests = rows.filter((r) => r.status === 'submitted')
  const open = rows.filter((r) => r.status === 'open')
  const make = () => start(async () => {
    setError('')
    const r = await createRegLinkAction()
    if (!r.ok) return setError(r.error)
    setAsking(false); setMade(r.data!); router.refresh()
  })
  const copy = async (url: string) => { try { await navigator.clipboard.writeText(url); notify('Link copied') } catch { notify('Copy the link by hand') } }
  if (!canMake && !requests.length) return null
  return (
    <section className="page-container" style={{ paddingBottom: 0 }}>
      <div className="panel" style={{ padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Link2 size={18} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <strong>Registration requests {requests.length > 0 && <span className="status-badge status-amber" style={{ marginLeft: 6 }}>{requests.length} waiting</span>}</strong>
            <small style={{ display: 'block', color: 'var(--muted)' }}>Send a student a one-time link: they fill in their own details, you add the course and fees here.{open.length ? ` ${open.length} link${open.length === 1 ? '' : 's'} sent and not filled in yet.` : ''}</small>
          </div>
          {open.length > 0 && <button type="button" className="filter-button" onClick={() => setShowOpen((v) => !v)}>{showOpen ? 'Hide' : 'Show'} links sent</button>}
          {canMake && <button type="button" className="button primary" onClick={() => { setError(''); setAsking(true) }}><Link2 size={16} /> Make registration link</button>}
        </div>
        {(requests.length > 0 || showOpen) && (
          <div className="table-scroll" style={{ marginTop: 12 }}><table>
            <thead><tr><th>Student</th><th>Status</th><th>Link made</th><th>Sent in</th><th /></tr></thead>
            <tbody>
              {[...requests, ...(showOpen ? open : [])].map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.name ?? 'Not filled in yet'}</strong>{r.phone && <small>{r.phone}</small>}</td>
                  <td>{r.status === 'submitted' ? <span className="status-badge status-amber"><span className="status-dot" />Waiting for course &amp; fees</span>
                    : <span className="status-badge status-slate"><span className="status-dot" />{r.openedAt ? 'Opened, not sent yet' : 'Not opened yet'}</span>}</td>
                  <td>{when(r.createdAt)}<small>{r.createdBy ?? '—'} · expires {when(r.expiresAt)}</small></td>
                  <td>{when(r.submittedAt)}</td>
                  <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                    {r.status === 'submitted' && canRegister && <a className="button primary small" href={`/registrations/new?request=${r.id}`}><UserPlus size={14} /> Register</a>}
                    {canMake && <DeleteButton word="Take back" icon={<X size={14} />} what={r.name ? `the request of ${r.name}` : 'this link'} text={r.status === 'submitted' ? 'The request is removed and its link stops working. The student would need a new link.' : 'The link stops working. You can make a new one any time.'} done="Taken back" run={() => cancelRegLinkAction(r.id)} onDone={() => router.refresh()} />}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
      {asking && (
        <Modal title="Make a registration link?" onClose={() => setAsking(false)}>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>A new link for one student. They open it, fill in their own details (name, contact, parents, address, education) and send them; the link then closes. It works only on the first phone or computer that opens it, and expires in 7 days. You add the course and fees when you register them.</p>
          <Err msg={error} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setAsking(false)}>Cancel</button><button type="button" className="button primary" disabled={pending} onClick={make}>{pending ? 'Making…' : 'Make link'}</button></div>
        </Modal>
      )}
      {made && (
        <Modal title="Registration link ready" onClose={() => setMade(null)}>
          <p className="section-hint" style={{ margin: '-8px 0 10px' }}>Send it to the student. It works once, until {when(made.expiresAt)}. When they send their details, they show up here.</p>
          <input readOnly value={made.url} onFocus={(e) => e.currentTarget.select()} style={{ width: '100%', height: 44, padding: '0 12px', border: '1px solid #dcdff0', borderRadius: 10, fontSize: 13 }} aria-label="Registration link" />
          <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="button secondary" onClick={() => copy(made.url)}><Copy size={15} /> Copy</button>
            <a className="button secondary" href={`https://wa.me/?text=${encodeURIComponent(`Please fill in your details for your registration: ${made.url}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={15} /> WhatsApp</a>
            <a className="button secondary" href={made.url} target="_blank" rel="noreferrer" title="Opening it here uses it up: only the student should open it"><ExternalLink size={15} /> Open</a>
            <button type="button" className="button primary" onClick={() => setMade(null)}>Done</button>
          </div>
        </Modal>
      )}
    </section>
  )
}
