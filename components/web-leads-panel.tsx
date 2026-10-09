'use client'
// Website leads: every form sent on the institute websites, by website. A website set on a branch sends its leads
// straight to that branch as Leads; the rest wait here until head office sends them to a branch.
import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { ExternalLink, Globe, Search, Send } from 'lucide-react'
import { assignWebLeadAction, listWebLeadsAction } from '@/app/actions'
import { isMobile } from '@/modules/people/phone'
import type { WebLeadRow, WebSite } from '@/modules/web-leads/service'

type Branch = { id: string; code: string; name: string }
const fmtTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const MATCHED: Record<string, string> = { website: 'by its website', location: 'by place', manual: 'by head office' }

export function WebLeadsPanel({ rows, total, sites, branches, canAssign, canOpenLead, isHeadOffice, notify }: {
  rows: WebLeadRow[]; total: number; sites: WebSite[]; branches: Branch[]; canAssign: boolean; canOpenLead: boolean; isHeadOffice: boolean; notify: (m: string) => void
}) {
  const [data, setData] = useState({ rows, total, sites })
  const [site, setSite] = useState('')
  const [state, setState] = useState('')
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<Record<string, string>>({})
  const [loading, startLoad] = useTransition()
  const [pending, start] = useTransition()
  const filters = JSON.stringify([site, state, q.trim()])
  const shown = useRef(filters) // the filters the rows on screen are for: the server's first page has none
  const seq = useRef(0)

  /** Fetches the list for the current filters (from `offset` = Show more). A dropped connection is told, not thrown. */
  const load = (offset = 0) => startLoad(async () => {
    const my = ++seq.current
    try {
      const r = await listWebLeadsAction({ site: site || undefined, state: state || undefined, q: q.trim() || undefined, offset })
      if (my !== seq.current) return // a newer search superseded this one
      if (!r.ok) return notify(r.error)
      // Show more: new arrivals shift the pages, so a lead already on screen is not added twice.
      setData((cur) => ({ rows: offset ? [...cur.rows, ...r.data!.rows.filter((x) => !cur.rows.some((c) => c.id === x.id))] : r.data!.rows, total: r.data!.total, sites: r.data!.sites }))
    } catch {
      notify('Could not load the website leads. Check the connection and try again.')
    }
  })
  useEffect(() => {
    if (shown.current === filters) return
    const t = setTimeout(() => { shown.current = filters; load(0) }, 300)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters])

  const send = (r: WebLeadRow) => start(async () => {
    const branchId = pick[r.id]
    if (!branchId) return notify('Choose the branch first')
    try {
      const res = await assignWebLeadAction(r.id, branchId)
      const to = branches.find((b) => b.id === branchId)?.name ?? 'the branch'
      notify(!res.ok ? res.error : res.data?.problem ? `${r.name} sent to ${to}, but: ${res.data.problem}` : res.data?.existing ? `${r.name} is already a lead in ${to}: the form was added to it` : `${r.name} is now a lead in ${to}`)
    } catch {
      notify('Could not send it. Check the connection and try again.')
    }
    load(0)
  })

  const waiting = data.sites.reduce((n, s) => n + s.waiting, 0)
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Overview / Web Leads</p><h1>Web Leads</h1>
          <p className="subheading">{isHeadOffice
            ? 'Forms sent on the institute websites. A website set on a branch (Branches) sends its leads straight to that branch; the others wait here for you to send them on.'
            : 'Forms sent on your branch website. Each one is also on the Leads page, ready to call.'}</p>
        </div>
      </div>

      {isHeadOffice && data.sites.length > 0 && (
        <div className="panel" style={{ padding: 14, marginBottom: 16 }}>
          <p className="section-hint" style={{ margin: '0 0 10px' }}>Websites ({data.sites.length}){waiting > 0 ? ` · ${waiting} lead${waiting === 1 ? '' : 's'} waiting for a branch` : ''}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {data.sites.map((s) => (
              <button key={s.host} type="button" className={`filter-button${site === s.host ? ' active' : ''}`} aria-pressed={site === s.host} onClick={() => setSite(site === s.host ? '' : s.host)}
                title={s.branchName ? `Goes to ${s.branchName}` : 'No branch has this website yet'}>
                <Globe size={13} /> {s.host} · {s.total}{s.branchName ? ` → ${s.branchName}` : s.waiting ? ` (${s.waiting} waiting)` : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="panel table-panel">
        <div className="table-toolbar">
          <label className="table-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone or e-mail…" aria-label="Search website leads" /></label>
          <div className="toolbar-controls">
            {data.sites.length > 1 && (
              <select className={`toolbar-select${site ? ' is-set' : ''}`} value={site} onChange={(e) => setSite(e.target.value)} aria-label="Website">
                <option value="">All websites</option>
                {data.sites.map((s) => <option key={s.host} value={s.host}>{s.host}</option>)}
              </select>
            )}
            <select className={`toolbar-select${state ? ' is-set' : ''}`} value={state} onChange={(e) => setState(e.target.value)} aria-label="State">
              <option value="">All</option>
              {isHeadOffice && <option value="waiting">Waiting for a branch</option>}
              <option value="placed">Made a lead</option>
              <option value="problem">Not made a lead</option>
            </select>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Received</th><th>Name</th><th>Course &amp; place</th><th>Website</th><th>Branch</th><th>Lead / action</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtTime(r.submittedAt)}</td>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.phone ?? '—'}{r.email ? ` · ${r.email}` : ''}</span>{r.message && <small style={{ display: 'block', color: 'var(--muted)', maxWidth: 240 }}>{r.message.length > 110 ? `${r.message.slice(0, 110)}…` : r.message}</small>}</div></td>
                  <td>{r.course ?? '—'}{r.location && <small style={{ display: 'block' }}>{r.location}</small>}</td>
                  <td>
                    <strong className="id-text">{r.siteHost}</strong>
                    {r.sourceUrl && <a href={r.sourceUrl} target="_blank" rel="noreferrer noopener" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 }}>{pagePath(r.sourceUrl)} <ExternalLink size={11} /></a>}
                  </td>
                  <td>
                    {r.branchName ? <><strong>{r.branchName}</strong><small style={{ display: 'block' }}>{MATCHED[r.matchedBy ?? ''] ?? ''}</small></>
                      : <span className="status-badge status-amber"><span className="status-dot" />Waiting</span>}
                  </td>
                  <td>
                    {r.enquiryNo ? (canOpenLead ? <Link href={`/enquiries/update?q=${encodeURIComponent(r.enquiryNo)}`} className="id-text">{r.enquiryNo}</Link> : <span className="id-text">{r.enquiryNo}</span>)
                      : !isMobile(r.phone) ? <span className="status-badge status-red" title="Without a valid mobile number it cannot be made a lead. Contact them from the details shown."><span className="status-dot" />No valid mobile</span>
                      // Waiting for a branch, or it failed to become a lead (r.problem): head office sends it (again).
                      : (!r.branchId || r.problem) && canAssign ? (
                        <div style={{ display: 'grid', gap: 6, minWidth: 170 }}>
                          <select className="toolbar-select" style={{ maxWidth: 'none' }} value={pick[r.id] ?? ''} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })} aria-label={`Branch for ${r.name}`}>
                            <option value="">Choose branch…</option>
                            {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                          </select>
                          <button type="button" className="filter-button" style={{ justifyContent: 'center' }} disabled={pending || !pick[r.id]} onClick={() => send(r)}><Send size={13} /> Send to branch</button>
                        </div>
                      ) : r.problem ? <span className="status-badge status-red" title={r.problem}><span className="status-dot" />Not made a lead</span> : '—'}
                  </td>
                </tr>
              ))}
              {!data.rows.length && <tr><td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{loading ? 'Loading…' : 'No website leads yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        {data.rows.length < data.total && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 14 }}>
            <button type="button" className="button secondary" disabled={loading} onClick={() => load(data.rows.length)}>{loading ? 'Loading…' : `Show more (${data.total - data.rows.length} left)`}</button>
          </div>
        )}
      </div>
    </section>
  )
}

/** '/courses/autocad?utm=x' from a full page address, for a short link text. */
function pagePath(url: string) {
  try { const u = new URL(url); return (u.pathname + u.search).slice(0, 48) || '/' } catch { return url.slice(0, 48) }
}
