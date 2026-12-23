'use client'
// Pieces the partner portal and the B2B page share: a partner's two links with their QR codes (copy, open, download),
// and the partner's fee sheet (a PDF shown on the page, or a Word file's text and tables).
import { useEffect, useState } from 'react'
import { Copy, Download, ExternalLink, FileText, QrCode } from 'lucide-react'
import type { FeeSheet } from '@/modules/b2b/service'
import type { DocBlock } from '@/lib/import/docx'

const LINKS = [
  { type: 'lead', title: 'Lead form', about: 'Name, mobile and course: for anyone interested. It reaches the institute as your lead.' },
  { type: 'register', title: 'Registration form', about: 'The full registration form: for a student ready to join. They count as your student once registered.' },
] as const

/** A partner's lead and registration links with their QR codes. `partnerId` for staff (any partner); the partner's own without it. */
export function ReferLinks({ code, partnerId, notify }: { code: string; partnerId?: string; notify: (m: string) => void }) {
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])
  const qr = (type: string, extra = '') => `/api/b2b/qr?type=${type}${partnerId ? `&partner=${partnerId}` : ''}${extra}`
  return (
    <div className="rf-links">
      {LINKS.map((l) => {
        const url = `${origin}/refer/${code}${l.type === 'register' ? '/register' : ''}`
        return (
          <div key={l.type} className="rf-link">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr(l.type)} alt={`QR code of the ${l.title.toLowerCase()}`} width={150} height={150} />
            <div>
              <strong><QrCode size={15} /> {l.title}</strong>
              <p>{l.about}</p>
              <code>{origin ? url : '…'}</code>
              <div className="row-actions">
                <button type="button" className="filter-button" onClick={() => { void navigator.clipboard?.writeText(url); notify('Link copied') }}><Copy size={13} /> Copy link</button>
                <a className="filter-button" href={url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>
                <a className="button primary small" href={qr(l.type, '&download=1')} download><Download size={13} /> QR (PNG)</a>
                <a className="filter-button" href={qr(l.type, '&format=svg&download=1')} download>SVG</a>
              </div>
            </div>
          </div>
        )
      })}
      <style>{`
.rf-links { display: grid; gap: 14px; }
.rf-link { display: flex; gap: 16px; align-items: flex-start; padding: 14px; border: 1px solid #e6e8f2; border-radius: 14px; background: #fff; }
.rf-link img { flex: none; width: 150px; height: 150px; border-radius: 10px; border: 1px solid #eef0f6; background: #fff; }
.rf-link strong { display: flex; align-items: center; gap: 6px; font-size: 15px; }
.rf-link p { margin: 4px 0 8px; color: #6b7394; font-size: 13px; }
.rf-link code { display: block; margin-bottom: 10px; padding: 7px 10px; border-radius: 8px; background: #f4f6ff; font-size: 12.5px; word-break: break-all; }
@media (max-width: 560px) { .rf-link { flex-direction: column; align-items: center; text-align: center; } .rf-link .row-actions { justify-content: center; } }
`}</style>
    </div>
  )
}

/** A partner's fee sheet: the PDF on the page, or the Word file's headings, paragraphs and tables; with a download. */
export function FeeSheetView({ partnerId, sheet }: { partnerId: string; sheet: FeeSheet }) {
  const file = `/b2b-files/fee-sheet/${partnerId}`
  const pdf = sheet.mime === 'application/pdf'
  return (
    <div className="fs-view">
      <div className="fs-head">
        <span><FileText size={15} /> <strong>{sheet.name}</strong> · updated {new Date(sheet.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        <div className="row-actions">
          {pdf && <a className="filter-button" href={file} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>}
          <a className="button primary small" href={`${file}?download=1`} download><Download size={13} /> Download</a>
        </div>
      </div>
      {pdf ? <iframe src={file} title={sheet.name} className="fs-pdf" /> : <Blocks blocks={sheet.blocks ?? []} />}
      <style>{`
.fs-view { display: grid; gap: 12px; }
.fs-head { display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center; }
.fs-head > span { display: inline-flex; align-items: center; gap: 6px; color: #3a4062; font-size: 13.5px; }
.fs-pdf { width: 100%; height: min(78vh, 900px); border: 1px solid #e6e8f2; border-radius: 12px; background: #f6f7fb; }
.fs-doc h3 { margin: 16px 0 6px; font-size: 16px; color: #10186a; }
.fs-doc p { margin: 6px 0; color: #232a4d; line-height: 1.5; white-space: pre-line; }
.fs-doc table { width: 100%; min-width: 0; border-collapse: collapse; margin: 10px 0; font-size: 13.5px; }
.fs-doc th, .fs-doc td { border: 1px solid #e3e6f0; padding: 8px 10px; text-align: left; vertical-align: top; white-space: pre-line; }
.fs-doc thead th { background: #10186a; color: #fff; font-weight: 700; }
.fs-doc tbody tr:nth-child(even) td { background: #f8f9fd; }
`}</style>
    </div>
  )
}

/** A Word file's blocks: the first row of each table is its heading row. */
function Blocks({ blocks }: { blocks: DocBlock[] }) {
  if (!blocks.length) return <p className="section-hint">This file has no text to show: download it instead.</p>
  return (
    <div className="fs-doc">
      {blocks.map((b, i) => b.t === 'h' ? <h3 key={i}>{b.text}</h3> : b.t === 'p' ? <p key={i}>{b.text}</p> : (
        <div key={i} className="table-scroll"><table>
          <thead><tr>{b.rows[0].map((c, j) => <th key={j}>{c}</th>)}</tr></thead>
          <tbody>{b.rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
        </table></div>
      ))}
    </div>
  )
}
