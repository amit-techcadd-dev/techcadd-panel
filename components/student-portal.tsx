'use client'

import { useState, useTransition } from 'react'
import { WEEKDAYS } from '@/components/timetable'
import type { TimetableEntry } from '@/modules/academics/service'
import { requestCertificateAction } from '@/app/actions'
import { logoutAction } from '@/app/login/actions'
import { ChangePasswordForm } from '@/components/change-password'
import { paymentChannel } from '@/modules/fees/plan'
import { PortalProfile } from '@/components/portal-profile'
import type { MyProfile, PortalItem } from '@/modules/portal/service'

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

export function StudentPortal({ name, items, classes = [], profile = null }: { name: string; items: PortalItem[]; classes?: TimetableEntry[]; profile?: MyProfile | null }) {
  const [msg, setMsg] = useState('')
  const [pending, start] = useTransition()
  // every receipt of every course, newest first: shown on top
  const receipts = items.flatMap((i) => i.receipts.map((r) => ({ ...r, course: i.fee.course }))).sort((x, y) => (x.paidAt < y.paidAt ? 1 : -1))
  const card: React.CSSProperties = { background: '#fff', borderRadius: 14, boxShadow: '0 8px 30px #17203312', padding: 20, marginBottom: 16 }
  return (
    <main style={{ minHeight: '100vh', background: '#f5f7fa', padding: '20px 14px', fontFamily: 'system-ui, sans-serif', color: '#1e293b' }}>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div><div style={{ fontSize: 12, letterSpacing: '.08em', color: '#64748b' }}>TECHCADD · STUDENT PORTAL</div><h1 style={{ margin: '4px 0 0', fontSize: 24 }}>Hello, {name.split(' ')[0]}</h1></div>
          <form action={logoutAction}><button className="filter-button" type="submit">Sign out</button></form>
        </header>
        {msg && <div role="status" style={{ ...card, padding: 12, background: '#eff6ff', color: '#1d4ed8', fontSize: 13 }}>{msg}</div>}
        {!items.length && <div style={card}>No enrolments found on your account yet. Please contact your branch.</div>}
        {profile && <PortalProfile name={name} profile={profile} card={card} onMsg={setMsg} />}
        {receipts.length > 0 && (
          <section style={card} aria-label="My fee receipts">
            <h2 style={{ margin: '0 0 4px', fontSize: 16 }}>My fee receipts</h2>
            <p style={{ margin: '0 0 8px', fontSize: 12, color: '#64748b' }}>Every payment you made, newest first. Online payments get an e-receipt; all fees are non-refundable.</p>
            {receipts.map((r) => {
              const online = paymentChannel(r.mode) === 'online'
              return (
                <div key={r.receiptNo} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 13, padding: '9px 0', borderTop: '1px solid #eef2f7' }}>
                  <span>
                    <strong>{inr(r.amount)}</strong> · {fmt(r.paidAt)}
                    <span style={{ marginLeft: 8, padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: online ? '#dbeafe' : '#f1f5f9', color: online ? '#1d4ed8' : '#475569' }}>{r.paperSlip ? `Paper slip · ${r.mode}` : online ? 'E-receipt · online' : `Receipt · ${r.mode}`}</span>
                    <br /><span style={{ color: '#64748b' }}>{r.receiptNo} · {r.course}</span>
                  </span>
                  <span style={{ display: 'flex', gap: 8 }}>
                    <a className="filter-button" href={`/receipts/${encodeURIComponent(r.receiptNo)}`} target="_blank" rel="noreferrer">View</a>
                    <a className="filter-button" href={`/receipts/${encodeURIComponent(r.receiptNo)}/pdf`}>{r.paperSlip ? 'Download slip' : 'Download PDF'}</a>
                  </span>
                </div>
              )
            })}
          </section>
        )}
        {classes.length > 0 && (
          <section style={card} aria-label="My classes">
            <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>My classes</h2>
            {classes.map((c) => (
              <div key={c.batchId} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid #eef2f6', fontSize: 13 }}>
                <span><strong>{c.name}</strong><br /><span style={{ color: '#64748b' }}>{c.course}{c.room ? ` · Room ${c.room}` : ''}</span></span>
                <span style={{ textAlign: 'right', color: '#334155' }}>{c.days.length && c.start ? <>{c.days.map((d) => WEEKDAYS[d - 1]).join(', ')}<br />{c.start}–{c.end}</> : c.timing ?? 'Timing to be announced'}</span>
              </div>
            ))}
          </section>
        )}
        {items.map(({ fee, cert }) => {
          const el = cert?.eligibility
          return (
            <section key={fee.registrationId} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div><div style={{ fontWeight: 700, fontSize: 17 }}>{fee.course}</div><div style={{ color: '#64748b', fontSize: 12 }}>{fee.regNo} · {fee.status.replace('_', ' ')}</div></div>
                <div style={{ textAlign: 'right' }}><div style={{ fontSize: 12, color: '#64748b' }}>Attendance</div><div style={{ fontWeight: 700, fontSize: 20 }}>{el && el.sessionsTotal ? `${el.attendancePct}%` : '—'}</div></div>
              </div>

              <h2 style={{ fontSize: 13, margin: '16px 0 6px', color: '#475569' }}>Fees</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                {[['Total', inr(fee.charged - fee.discounted)], ['Paid', inr(fee.paid)], ['Balance', fee.balance > 0 ? inr(fee.balance) : 'Cleared']].map(([k, v]) => (
                  <div key={k} style={{ background: '#f8fafc', borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: '#64748b' }}>{k}</div><div style={{ fontWeight: 700 }}>{v}</div></div>
                ))}
              </div>
              {fee.nextDue && <p style={{ fontSize: 13, color: fee.daysOverdue > 0 ? '#b91c1c' : '#475569' }}>Next installment: <strong>{inr(fee.nextDueAmount ?? 0)}</strong> by <strong>{fmt(fee.nextDue)}</strong>{fee.daysOverdue > 0 ? ` (${fee.daysOverdue} days overdue)` : ''}</p>}


              <h2 style={{ fontSize: 13, margin: '14px 0 6px', color: '#475569' }}>Certificate</h2>
              {cert?.certificateId && cert.verificationHash ? (
                <p style={{ fontSize: 13 }}>
                  {cert.revoked ? <strong style={{ color: '#b91c1c' }}>Revoked</strong> : <strong style={{ color: '#15803d' }}>Issued</strong>} · {cert.certNo} ·{' '}
                  <a href={`/verify/${cert.verificationHash}/certificate`} target="_blank" rel="noreferrer" style={{ color: '#1d4ed8' }}>View / print</a>
                </p>
              ) : el?.eligible ? (
                cert?.requestStatus === 'pending'
                  ? <p style={{ fontSize: 13 }}>Your request is with the branch manager for approval.</p>
                  : <button className="button primary" disabled={pending} onClick={() => start(async () => { const r = await requestCertificateAction(fee.registrationId); setMsg(r.ok ? 'Certificate requested. You will see it here once approved.' : r.error) })}>Request certificate</button>
              ) : (
                <div style={{ fontSize: 13 }}>
                  <p style={{ margin: '0 0 6px' }}>Not yet available. What is left:</p>
                  <ul style={{ margin: 0, paddingLeft: 18, color: '#b45309' }}>{el?.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                </div>
              )}
            </section>
          )
        })}
        <details style={{ ...card, padding: 14 }}><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Change my password</summary><div style={{ marginTop: 10 }}><ChangePasswordForm /></div></details>
      </div>
    </main>
  )
}
