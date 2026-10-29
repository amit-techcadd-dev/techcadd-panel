'use client'
// Print Certificates (Documents): the printing queue. Every certificate issued shows up here as "To print"; the
// Download button fetches its PDF and, as the download goes out, the server marks it printed (when, by whom). A student
// with a project certificate has two to print, each marked on its own. Filters and search live in the address.
import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { CheckCircle2, Download, Eye, Printer, Search } from 'lucide-react'
import { useNotify } from '@/components/panel-shell'
import type { PrintKind, PrintMark, PrintQueue, PrintRow } from '@/modules/certificates/printing'
import { useNavRouter } from '@/components/nav-progress'

const day = (k: string) => new Date(k).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const when = (k: string) => new Date(k).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

export function PrintDesk({ data: d, filters, canPrint, showBranch }: {
  data: PrintQueue
  filters: { q: string; status: string }
  canPrint: boolean
  showBranch: boolean
}) {
  const router = useNavRouter()
  const path = usePathname()
  const notify = useNotify()
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState(filters.q)
  const go = (patch: Partial<typeof filters>) => {
    const next = { ...filters, ...patch }
    router.push(`${path}?${new URLSearchParams(Object.entries(next).filter(([k, v]) => v && !(k === 'status' && v === 'waiting')))}`)
  }

  // the download: fetch the PDF, hand it to the browser as a file, then refresh (the server has marked it printed)
  const download = async (r: PrintRow, kind: PrintKind) => {
    const key = `${r.certificateId}:${kind}`
    setBusy(key)
    try {
      const res = await fetch(`${path}/${r.certificateId}/pdf${kind === 'project' ? '?kind=project' : ''}`, { cache: 'no-store' })
      if (!res.ok) return notify((await res.text()) || 'Could not download')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `${r.certNo}${kind === 'project' ? '-project' : ''}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
      notify(`${r.certNo}${kind === 'project' ? ' (project)' : ''} downloaded · marked printed`)
      router.refresh()
    } catch {
      notify('Could not download: check the connection and try again')
    } finally {
      setBusy(null)
    }
  }

  const chips: [string, string, number][] = [['waiting', 'To print', d.counts.waiting], ['printed', 'Printed', d.counts.printed], ['all', 'All', d.counts.all]]

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Documents / Print Certificates</p>
          <h1>Print certificates</h1>
          <p className="subheading">Every certificate issued shows up here to print. Download it to print: the download marks it printed by itself, with the time and who printed it. Printed ones move to Printed and can be downloaded again.</p>
        </div>
      </div>

      <div className="table-summary">
        <div><strong className="text-amber">{d.counts.waiting}</strong><span>To print</span></div>
        <div><strong className="text-green">{d.counts.printed}</strong><span>Printed</span></div>
        <div><strong>{d.counts.all}</strong><span>Issued (valid)</span></div>
      </div>

      <div className="panel col-filters">
        <div className="col-presets" role="group" aria-label="Show">{chips.map(([v, l, n]) => <button key={v} type="button" className={filters.status === v ? 'on' : ''} onClick={() => go({ status: v })}>{l} · {n}</button>)}</div>
        <div className="col-controls">
          <form onSubmit={(e) => { e.preventDefault(); go({ q }) }}><label>Search<span className="cd-search"><Search size={15} /><input value={q} placeholder="Name, phone, registration or certificate no." onChange={(e) => setQ(e.target.value)} /></span></label></form>
        </div>
      </div>

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>{filters.status === 'printed' ? 'Printed certificates' : filters.status === 'all' ? 'All issued certificates' : 'Waiting to be printed'}</h2><span>{d.rows.length < d.total ? `Showing ${d.rows.length} of ${d.total}. Search to narrow.` : `${d.rows.length} certificate${d.rows.length === 1 ? '' : 's'}.`} Oldest issued first.</span></div></div>
        <div className="table-scroll"><table>
          <thead><tr><th>Student</th><th>Course</th>{showBranch && <th>Branch</th>}<th>Certificate</th><th>Issued</th><th>Print status</th><th>Download</th></tr></thead>
          <tbody>
            {d.rows.map((r) => (
              <tr key={r.certificateId}>
                <td><strong>{r.name}</strong><small>{r.regNo}</small></td>
                <td>{r.course}{r.projectCertificate && <small className="cd-proj">+ Project certificate</small>}</td>
                {showBranch && <td>{r.branch}</td>}
                <td>{r.certNo}</td>
                <td>{day(r.issuedAt)}</td>
                <td>
                  {r.printed
                    ? <span className="status-badge status-green"><span className="status-dot" />Printed</span>
                    : <span className="status-badge status-amber"><span className="status-dot" />To print</span>}
                  <Mark label="Course" m={r.coursePrint} />
                  {r.projectCertificate && <Mark label="Project" m={r.projectPrint} />}
                </td>
                <td>
                  <div className="row-actions">
                    {canPrint
                      ? <>
                          <button className={`button small ${r.coursePrint ? 'secondary' : 'primary'}`} disabled={!!busy} title={r.coursePrint ? 'Download again to reprint' : 'Download to print: marks it printed'} onClick={() => download(r, 'course')}>
                            <Download size={14} /> {busy === `${r.certificateId}:course` ? 'Downloading…' : r.coursePrint ? 'Course again' : 'Course certificate'}
                          </button>
                          {r.projectCertificate && (
                            <button className={`button small ${r.projectPrint ? 'secondary' : 'primary'}`} disabled={!!busy} title={r.projectPrint ? 'Download again to reprint' : 'Download to print: marks it printed'} onClick={() => download(r, 'project')}>
                              <Download size={14} /> {busy === `${r.certificateId}:project` ? 'Downloading…' : r.projectPrint ? 'Project again' : 'Project certificate'}
                            </button>
                          )}
                        </>
                      : <small>Printing staff download it</small>}
                    <a className="filter-button" href={`/verify/${r.hash}/certificate`} target="_blank" rel="noreferrer" title="Look at it (does not mark it printed)"><Eye size={14} /> View</a>
                  </div>
                </td>
              </tr>
            ))}
            {!d.rows.length && <tr><td colSpan={showBranch ? 7 : 6} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{filters.status === 'waiting'
              ? <><Printer size={16} style={{ verticalAlign: -3 }} /> Nothing to print. Certificates appear here as soon as they are issued.</>
              : 'No certificates match.'}</td></tr>}
          </tbody>
        </table></div>
      </div>
    </section>
  )
}

function Mark({ label, m }: { label: string; m: PrintMark }) {
  return m
    ? <small className="text-green" title={`Downloaded ${m.times} time${m.times === 1 ? '' : 's'}`}><CheckCircle2 size={12} style={{ verticalAlign: -2 }} /> {label}: {when(m.at)}{m.by ? ` · ${m.by}` : ''}{m.times > 1 ? ` · ×${m.times}` : ''}</small>
    : <small className="text-amber">{label}: not printed</small>
}
