'use client'
// Help Desk: the tickets students raise from their portal. Pick one to read the thread, answer (the student is
// e-mailed), or close it. Open = waiting for the branch; answered = waiting for the student.
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, LifeBuoy, Send } from 'lucide-react'
import { closeTicketAction, replyTicketAction, ticketMessagesAction } from '@/app/actions'
import { Err } from '@/components/modal'
import { useNotify } from '@/components/panel-shell'
import type { TicketMessage, TicketRow } from '@/modules/support/service'

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
export const TICKET_STATUS: Record<TicketRow['status'], { label: string; tone: string }> = {
  open: { label: 'Waiting for reply', tone: 'amber' }, answered: { label: 'Answered', tone: 'blue' }, closed: { label: 'Closed', tone: 'slate' },
}

export function HelpDesk({ rows, categories, showBranch }: { rows: TicketRow[]; categories: Record<string, string>; showBranch: boolean }) {
  const router = useRouter()
  const notify = useNotify()
  const [filter, setFilter] = useState<'open' | 'answered' | 'closed' | 'all'>('open')
  const [openId, setOpenId] = useState<string | null>(null)
  const shown = rows.filter((r) => filter === 'all' || r.status === filter)
  const current = rows.find((r) => r.id === openId) ?? null
  const count = (s: string) => rows.filter((r) => r.status === s).length
  return (
    <section className="page-container table-page">
      <div className="page-heading"><div><p className="eyebrow">Management / Help Desk</p><h1>Help Desk</h1><p className="subheading">Questions students raise from their portal. Answer here: the student sees it in their portal and gets an e-mail.</p></div></div>
      <div className="hd-layout">
        <div className="panel hd-list">
          <div className="cd-tabs" role="tablist">
            {([['open', 'Waiting'], ['answered', 'Answered'], ['closed', 'Closed'], ['all', 'All']] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}<b>{k === 'all' ? rows.length : count(k)}</b></button>
            ))}
          </div>
          {shown.map((t) => (
            <button key={t.id} type="button" className={`hd-item${t.id === openId ? ' on' : ''}`} onClick={() => setOpenId(t.id)}>
              <span className="hd-item-top"><strong>{t.subject}</strong><span className={`status-badge status-${TICKET_STATUS[t.status].tone}`}><span className="status-dot" />{TICKET_STATUS[t.status].label}</span></span>
              <small>{t.ticketNo} · {categories[t.category] ?? t.category} · {t.student}{t.regNo ? ` (${t.regNo})` : ''}{showBranch && t.branch ? ` · ${t.branch}` : ''}</small>
              <small>{t.messages} message{t.messages === 1 ? '' : 's'} · {when(t.updatedAt)}</small>
            </button>
          ))}
          {!shown.length && <p className="section-hint" style={{ padding: 20, textAlign: 'center' }}>{filter === 'open' ? 'Nothing is waiting for a reply.' : 'No tickets here.'}</p>}
        </div>
        <div className="panel hd-thread">
          {current ? <Thread key={current.id} t={current} categories={categories} onChanged={(m) => { notify(m); router.refresh() }} />
            : <div className="hd-empty"><LifeBuoy size={34} /><p>Pick a ticket to read and answer it.</p></div>}
        </div>
      </div>
    </section>
  )
}

function Thread({ t, categories, onChanged }: { t: TicketRow; categories: Record<string, string>; onChanged: (m: string) => void }) {
  const [msgs, setMsgs] = useState<TicketMessage[] | null>(null)
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const load = () => ticketMessagesAction(t.id).then((r) => (r.ok ? setMsgs(r.data!) : setError(r.error)))
  useEffect(() => { void load() }, [t.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => start(async () => {
    setError('')
    const r = await replyTicketAction(t.id, reply)
    if (!r.ok) return setError(r.error)
    setReply(''); await load(); onChanged(`Answer sent to ${t.student}`)
  })
  const close = () => start(async () => { const r = await closeTicketAction(t.id); if (!r.ok) return setError(r.error); onChanged(`${t.ticketNo} closed`) })
  return (
    <>
      <div className="hd-thread-head">
        <div><h2>{t.subject}</h2><small>{t.ticketNo} · {categories[t.category] ?? t.category} · {t.student}{t.regNo ? ` (${t.regNo})` : ''}{t.phone ? ` · ${t.phone}` : ''}</small></div>
        {t.status !== 'closed' && <button type="button" className="filter-button" disabled={pending} onClick={close}><CheckCircle2 size={14} /> Close ticket</button>}
      </div>
      <div className="hd-msgs">
        {msgs === null ? <p className="section-hint">Loading…</p> : msgs.map((m) => (
          <div key={m.id} className={`hd-msg${m.fromStaff ? ' staff' : ''}`}>
            <div className="hd-bubble">{m.body}</div>
            <small>{m.fromStaff ? m.author ?? 'Branch' : t.student} · {when(m.at)}</small>
          </div>
        ))}
      </div>
      {t.status === 'closed' ? <p className="section-hint" style={{ margin: 0 }}>This ticket is closed. If the student writes again it opens again.</p> : (
        <div className="hd-reply">
          <textarea rows={3} value={reply} placeholder={`Answer ${t.student.split(' ')[0]}…`} onChange={(e) => { setReply(e.target.value); setError('') }} />
          <Err msg={error} />
          <div className="modal-actions" style={{ marginTop: 8 }}><button type="button" className="button primary" disabled={pending || reply.trim().length < 2} onClick={send}><Send size={14} /> {pending ? 'Sending…' : 'Send answer'}</button></div>
        </div>
      )}
    </>
  )
}
