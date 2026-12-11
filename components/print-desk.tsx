'use client'
// Print Certificates (Documents): the printing queue. A certificate shows up here as "To print" once someone asks for it
// ("Request printing" on Issue Certificate / Certificate Requests, which also locks it); the
// Download button fetches its PDF and, as the download goes out, the server marks it printed (when, by whom). A student
// with a project certificate has two to print, each marked on its own. Filters and search live in the address.
import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { CheckCheck, CheckCircle2, Download, Eye, Printer, Search } from 'lucide-react'
import { useNotify } from '@/components/panel-shell'
import type { PrintKind, PrintMark, PrintQueue, PrintRow } from '@/modules/certificates/printing'
import { useNavRouter } from '@/components/nav-progress'
import { Stat } from '@/components/summary-cards'
import { Err, Modal } from '@/components/modal'
import { BulkBar, SelectAllTh, SelectTd } from '@/components/bulk-bar'
import { bulkMessage, useSelection } from '@/components/use-selection'
import { Pager } from '@/components/pager'
import { storeSize } from '@/components/use-paged-list'
import { bulkMarkPrintedAction, markAllPrintedAction } from '@/app/bulk-actions'

const day = (k: string) => new Date(k).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const when = (k: string) => new Date(k).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

export function PrintDesk({ data: d, filters, page = 0, size = 25, canPrint, canMark = false, showBranch }: {
  data: PrintQueue
  filters: { q: string; status: string }
  /** the page shown (from 0) and rows per page: in the address, so a page can be shared or reloaded */
  page?: number; size?: number
  canPrint: boolean
  /** mark printed without downloading (printing:complete): the ticked ones, or all waiting */
  canMark?: boolean
  showBranch: boolean
}) {
  const router = useNavRouter()
  const path = usePathname()
  const notify = useNotify()
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState(filters.q)
  // a new search or view starts again at page 1; the rows-per-page stays
  const go = (patch: Partial<typeof filters> & { page?: number; size?: number }) => {
    const next: Record<string, string> = { ...filters }
    for (const [k, v] of Object.entries(patch)) if (k !== 'page' && k !== 'size') next[k] = String(v)
    const rows = patch.size ?? size
    if (rows !== 25) next.size = String(rows)
    const p = patch.page ?? 0
    if (p > 0) next.page = String(p + 1)
    router.push(`${path}?${new URLSearchParams(Object.entries(next).filter(([k, v]) => v && !(k === 'status' && v === 'waiting')))}`)
  }
  const pages = Math.max(1, Math.ceil(d.total / size))

  // ticking rows: download them one after another, or mark them printed without downloading
  const sel = useSelection(d.rows, (r) => r.certificateId, { ...filters, page, size })
  const [bulkBusy, setBulkBusy] = useState(false)
  const [askAll, setAskAll] = useState(false)
  const picks = canPrint || canMark // a box on each row only for someone with a bulk action here
  const label = (id: string) => d.rows.find((r) => r.certificateId === id)?.certNo ?? ''
  const markSelected = async () => {
    setBulkBusy(true)
    const res = await bulkMarkPrintedAction(sel.ids)
    setBulkBusy(false)
    if (!res.ok) return notify(res.error)
    notify(bulkMessage(res.data!, 'marked printed', label))
    sel.clear()
    router.refresh()
  }
  const downloadSelected = async () => {
    setBulkBusy(true)
    let n = 0
    for (const r of sel.rows) {
      for (const kind of (r.projectCertificate ? ['course', 'project'] : ['course']) as PrintKind[]) if (await download(r, kind, true)) n++
    }
    setBulkBusy(false)
    notify(`${n} certificate${n === 1 ? '' : 's'} downloaded · marked printed`)
    sel.clear()
    router.refresh()
  }

  // the download: fetch the PDF, hand it to the browser as a file, then refresh (the server has marked it printed).
  // `many`: one of several in a row (Download selected): no message or refresh for each. True when it went out.
  const download = async (r: PrintRow, kind: PrintKind, many = false): Promise<boolean> => {
    const key = `${r.certificateId}:${kind}`
    setBusy(key)
    try {
      const res = await fetch(`${path}/${r.certificateId}/pdf${kind === 'project' ? '?kind=project' : ''}`, { cache: 'no-store' })
      if (!res.ok) { notify(`${r.certNo}: ${(await res.text()) || 'Could not download'}`); return false }
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `${r.certNo}${kind === 'project' ? '-project' : ''}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
      if (!many) { notify(`${r.certNo}${kind === 'project' ? ' (project)' : ''} downloaded · marked printed`); router.refresh() }
      return true
    } catch {
      notify('Could not download: check the connection and try again')
      return false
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
          <p className="subheading">Only the certificates sent here with “Request printing” (from Issue Certificate or Certificate Requests, by a counsellor, manager or head office) show up; asking locks them, so what they print no longer changes. Download it to print: the download marks it printed by itself, with the time and who printed it. Printed ones move to Printed and can be downloaded again.</p>
        </div>
      </div>

      <div className="table-summary">
        {/* with a search on: what matches, "of" the number without the search */}
        <Stat value={d.counts.waiting} of={d.unsearched?.waiting} tone="text-amber" label="To print" />
        <Stat value={d.counts.printed} of={d.unsearched?.printed} tone="text-green" label="Printed" />
        <Stat value={d.counts.all} of={d.unsearched?.all} label="Asked to print" />
      </div>

      <div className="panel col-filters">
        <div className="col-presets" role="group" aria-label="Show">{chips.map(([v, l, n]) => <button key={v} type="button" className={filters.status === v ? 'on' : ''} onClick={() => go({ status: v })}>{l} · {n}</button>)}</div>
        <div className="col-controls">
          <form onSubmit={(e) => { e.preventDefault(); go({ q }) }}><label>Search<span className="cd-search"><Search size={15} /><input value={q} placeholder="Name, phone, registration or certificate no." onChange={(e) => setQ(e.target.value)} /></span></label></form>
        </div>
      </div>

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>{filters.status === 'printed' ? 'Printed certificates' : filters.status === 'all' ? 'All asked to print' : 'Waiting to be printed'}</h2><span>{d.total.toLocaleString('en-IN')} certificate{d.total === 1 ? '' : 's'}. {filters.status === 'printed' ? 'Latest printed first.' : 'Oldest asked first.'}</span></div>
          {canMark && filters.status !== 'printed' && d.counts.waiting > 0 && (
            <div className="row-actions"><button type="button" className="filter-button" disabled={bulkBusy} onClick={() => setAskAll(true)} title="Mark every certificate waiting (that matches the search) as printed, without downloading">
              <CheckCheck size={15} /> Mark all as printed · {d.counts.waiting}
            </button></div>
          )}
        </div>
        {picks && <BulkBar sel={sel} noun={sel.count === 1 ? 'certificate ticked' : 'certificates ticked'} busy={bulkBusy}>
          {canPrint && <button type="button" className="filter-button" disabled={bulkBusy || !!busy} onClick={downloadSelected} title="Downloads each one in turn (course and project); each download marks it printed. The browser may ask once to allow several downloads."><Download size={14} /> {bulkBusy && busy ? 'Downloading…' : 'Download selected'}</button>}
          {canMark && <button type="button" className="filter-button" disabled={bulkBusy} onClick={markSelected} title="Marks each one printed (course and project) without downloading; already printed ones are left as they are"><CheckCheck size={14} /> Mark as printed</button>}
        </BulkBar>}
        <div className="table-scroll"><table>
          <thead><tr>{picks && <SelectAllTh sel={sel} />}<th>Student</th><th>Course</th>{showBranch && <th>Branch</th>}<th>Certificate</th><th>Issued</th><th>Asked</th><th>Print status</th><th>Download</th></tr></thead>
          <tbody>
            {d.rows.map((r) => (
              <tr key={r.certificateId} className={sel.isOn(r.certificateId) ? 'row-picked' : undefined}>
                {picks && <SelectTd sel={sel} id={r.certificateId} label={r.certNo} />}
                <td><strong>{r.name}</strong><small>{r.regNo}</small></td>
                <td>{r.course}{r.projectCertificate && <small className="cd-proj">+ Project certificate</small>}</td>
                {showBranch && <td>{r.branch}</td>}
                <td>{r.certNo}</td>
                <td>{day(r.issuedAt)}</td>
                <td>{r.requestedAt ? when(r.requestedAt) : '—'}{r.requestedBy && <small>{r.requestedBy}</small>}</td>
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
            {!d.rows.length && <tr><td colSpan={(showBranch ? 8 : 7) + (picks ? 1 : 0)} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{filters.status === 'waiting'
              ? <><Printer size={16} style={{ verticalAlign: -3 }} /> Nothing to print. Certificates appear here once someone uses “Request printing” on them.</>
              : 'No certificates match.'}</td></tr>}
          </tbody>
        </table></div>
        <Pager page={page} pages={pages} total={d.total} shown={d.rows.length} loading={false} noun="certificates" size={size}
          setPage={(p) => go({ page: p })} setSize={(n) => { storeSize(n); go({ size: n }) }} />
      </div>
      {askAll && <MarkAllModal count={d.counts.waiting} search={filters.q} onClose={() => setAskAll(false)} onDone={(m) => { setAskAll(false); notify(m); sel.clear(); router.refresh() }} />}
    </section>
  )
}

/** "Mark all as printed": every certificate waiting that matches the search, after a confirm. */
function MarkAllModal({ count, search, onClose, onDone }: { count: number; search: string; onClose: () => void; onDone: (m: string) => void }) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const go = async () => {
    setPending(true)
    const res = await markAllPrintedAction(search)
    setPending(false)
    if (!res.ok) return setError(res.error)
    onDone(bulkMessage(res.data!, 'marked printed'))
  }
  return (
    <Modal title="Mark all as printed?" onClose={onClose}>
      <p className="section-hint" style={{ margin: 0, fontSize: 13, whiteSpace: 'normal' }}>
        {count} certificate{count === 1 ? '' : 's'} waiting{search ? <> that match “{search}”</> : ''} will be marked printed now, with your name and the time, <strong>without downloading them</strong>.
        Do this only for certificates already printed some other way. They move to Printed and can still be downloaded from there.
      </p>
      <Err msg={error} />
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending} onClick={go}>{pending ? 'Marking…' : `Mark ${count} as printed`}</button>
      </div>
    </Modal>
  )
}

function Mark({ label, m }: { label: string; m: PrintMark }) {
  return m
    ? <small className="text-green" title={`Downloaded ${m.times} time${m.times === 1 ? '' : 's'}`}><CheckCircle2 size={12} style={{ verticalAlign: -2 }} /> {label}: {when(m.at)}{m.by ? ` · ${m.by}` : ''}{m.times > 1 ? ` · ×${m.times}` : ''}</small>
    : <small className="text-amber">{label}: not printed</small>
}
