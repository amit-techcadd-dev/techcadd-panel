import { PrintButton } from '@/components/print-button'
import { arcLetters, durationText, fmtCertDate, ring, rosette, SEAL_TOP } from '@/lib/cert-art'

// The two techcadd certificates, A4 landscape:
//   course  — Course Completion Certificate: the student on the left, a grey ribbon with the techcadd seal on the right.
//   project — Project Certificate: a side column with the seal and the course details, the project on the right.
// Both carry the logo, the certificate number, the issue date and a QR code that opens the public verification.

export type CertData = {
  name: string; course: string; branch: string; certNo: string; issuedAt: string; revoked: boolean
  projectCertificate: boolean; department: string; joined: string; ended: string | null; durationWeeks: number | null; hours: number | null; modules: string[]; toolsLabel?: string
  signatures: { course: Signer[]; project: Signer[] }
}
export type CertKind = 'course' | 'project'
type Signer = { image: string | null; name: string | null; title: string }

/** Signature blocks side by side: the signature (or a blank line to sign by hand), the name and the title. */
function Signers({ list, style }: { list: Signer[]; style: React.CSSProperties }) {
  return (
    <div style={{ position: 'absolute', display: 'flex', gap: '12mm', ...style }}>
      {list.map((s, i) => (
        <div key={i} style={{ width: '58mm', fontFamily: 'system-ui, sans-serif' }}>
          <div style={{ height: '14mm', display: 'flex', alignItems: 'flex-end' }}>{s.image && <img src={s.image} alt="" style={{ maxHeight: '14mm', maxWidth: '56mm', objectFit: 'contain' }} />}</div>
          <div style={{ borderTop: '0.3mm solid #6b7280', paddingTop: '1.5mm', fontSize: '3mm', lineHeight: 1.4, color: '#555b66' }}>
            {s.name && <div style={{ color: '#2b2f38', fontWeight: 600 }}>{s.name}</div>}
            <div>{s.title}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

const NAVY = '#1f2a6b'
const SERIF = '"Cambria", "Georgia", "Times New Roman", serif'

export function CertificateSheet({ v, hash, qr, verifyUrl, kind }: { v: CertData; hash: string; qr: string; verifyUrl: string; kind: CertKind }) {
  const pdf = `/verify/${hash}/certificate/pdf${kind === 'project' ? '?kind=project' : ''}`
  return (
    <main style={{ background: '#e5e7eb', minHeight: '100vh', padding: '20px 12px', display: 'grid', justifyItems: 'center', gap: 16 }}>
      <style>{`
        @page { size: A4 landscape; margin: 0 }
        @media print { html, body { background: #fff !important } main { padding: 0 !important; background: #fff !important } .no-print { display: none !important } .sheet { box-shadow: none !important } }
        .sheet { position: relative; width: 297mm; height: 210mm; max-width: 100%; background: #fff; box-shadow: 0 10px 40px #0003; overflow: hidden; box-sizing: border-box; color: #2f3440; font-family: ${SERIF} }
        .sheet svg.art { position: absolute; inset: 0; width: 100%; height: 100% }
        .cert-tabs { display: flex; gap: 6px } .cert-tabs a { padding: 8px 14px; border-radius: 999px; background: #fff; color: #1f2a6b; font: 600 13px system-ui; text-decoration: none; border: 1px solid #c7cbe3 } .cert-tabs a.on { background: #1f2a6b; color: #fff }
      `}</style>
      <div className="no-print" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
        {v.projectCertificate && (
          <nav className="cert-tabs" aria-label="Certificate">
            <a href={`/verify/${hash}/certificate`} className={kind === 'course' ? 'on' : ''}>Course completion certificate</a>
            <a href={`/verify/${hash}/certificate?kind=project`} className={kind === 'project' ? 'on' : ''}>Project certificate</a>
          </nav>
        )}
        <PrintButton pdfHref={pdf} />
      </div>
      {kind === 'project' ? <ProjectSheet v={v} qr={qr} verifyUrl={verifyUrl} /> : <CourseSheet v={v} qr={qr} verifyUrl={verifyUrl} />}
      <div className="no-print" style={{ fontSize: 12, color: '#6b7280' }}>Verify: {verifyUrl}</div>
    </main>
  )
}

/** The round techcadd seal: a dotted edge, the words round the top, and the name in the middle. */
function Seal({ cx, cy, r, color }: { cx: number; cy: number; r: number; color: string }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#fff" stroke={color} strokeWidth={0.5} />
      <path d={ring(cx, cy, r - 1.6, 64, 0.32)} fill={color} />
      <circle cx={cx} cy={cy} r={r - 3.2} fill="none" stroke={color} strokeWidth={0.35} />
      <circle cx={cx} cy={cy} r={r * 0.52} fill="none" stroke={color} strokeWidth={0.6} />
      {arcLetters(SEAL_TOP, cx, cy, r - 5.6, Math.PI * 0.62, Math.PI * 2.38).map((l, i) => (
        <text key={i} x={l.x} y={l.y} fontSize={r * 0.12} fill={color} textAnchor="middle" dominantBaseline="middle" transform={`rotate(${l.deg} ${l.x} ${l.y})`} style={{ fontFamily: 'system-ui, sans-serif', fontWeight: 700, letterSpacing: 0 }}>{l.ch}</text>
      ))}
      <text x={cx} y={cy - 1} fontSize={r * 0.19} fill={NAVY} textAnchor="middle" style={{ fontFamily: 'system-ui, sans-serif', fontWeight: 800 }}>techcadd</text>
      <text x={cx} y={cy + r * 0.2} fontSize={r * 0.1} fill={color} textAnchor="middle" style={{ fontFamily: 'system-ui, sans-serif', fontWeight: 700, letterSpacing: 0.4 }}>CERTIFIED</text>
    </g>
  )
}

function Revoked() {
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
      <div style={{ transform: 'rotate(-20deg)', fontSize: '38mm', fontWeight: 800, color: '#dc2626', opacity: 0.22, border: '2mm solid #dc2626', padding: '0 10mm', letterSpacing: '0.1em' }}>REVOKED</div>
    </div>
  )
}

function Qr({ qr, size }: { qr: string; size: number }) {
  return <div style={{ width: `${size}mm`, height: `${size}mm` }} dangerouslySetInnerHTML={{ __html: qr }} />
}

/** Course Completion Certificate. */
function CourseSheet({ v, qr, verifyUrl }: { v: CertData; qr: string; verifyUrl: string }) {
  const span = [fmtCertDate(v.joined), fmtCertDate(v.ended ?? v.issuedAt)].filter(Boolean).join(' – ')
  const dur = durationText(v.durationWeeks, v.hours)
  return (
    <div className="sheet">
      <svg className="art" viewBox="0 0 297 210" aria-hidden>
        {/* frame with square corners, as on the design */}
        <rect x={4} y={4} width={289} height={202} fill="none" stroke="#b9bcc4" strokeWidth={0.6} />
        <rect x={6} y={6} width={285} height={198} fill="none" stroke="#d6d8de" strokeWidth={0.3} />
        {[[4, 4], [289, 4], [4, 202], [289, 202]].map(([x, y]) => <rect key={`${x}${y}`} x={x - 1.6} y={y - 1.6} width={3.2} height={3.2} fill="#fff" stroke="#9aa0ab" strokeWidth={0.4} />)}
        {/* the soft security pattern behind the text */}
        <g fill="none" stroke="#f3c98b" strokeWidth={0.12} opacity={0.32}>{rosette(120, 118, 95, 46, 60).map((d, i) => <path key={i} d={d} />)}</g>
        <g fill="none" stroke="#f3c98b" strokeWidth={0.12} opacity={0.26}>{rosette(232, 70, 70, 34, 48).map((d, i) => <path key={i} d={d} />)}</g>
        {/* the ribbon on the right, cut to a point at the bottom */}
        <path d="M200,4 H262 V150 L231,168 L200,150 Z" fill="#dfe3ea" stroke="#c4cad6" strokeWidth={0.4} />
        <path d="M203,4 V148.5 L231,164.5 L259,148.5 V4" fill="none" stroke="#fff" strokeWidth={0.5} />
        <Seal cx={231} cy={104} r={24} color="#5b6170" />
      </svg>

      <img src="/tce-logo.png" alt="techcadd" style={{ position: 'absolute', left: '22mm', top: '22mm', width: '92mm' }} />
      <div style={{ position: 'absolute', left: '205mm', width: '52mm', top: '24mm', textAlign: 'center', fontSize: '5.2mm', letterSpacing: '0.18em', color: '#3a3f4b', lineHeight: 1.5 }}>COURSE<br />COMPLETION<br />CERTIFICATE</div>

      <div style={{ position: 'absolute', left: '22mm', top: '62mm', width: '170mm' }}>
        <div style={{ fontSize: '3.6mm', color: '#555b66', letterSpacing: '0.04em' }}>{fmtCertDate(v.issuedAt)}</div>
        <div style={{ marginTop: '9mm', fontSize: '10mm', letterSpacing: '0.08em', color: '#2b2f38', lineHeight: 1.1, textTransform: 'uppercase' }}>{v.name}</div>
        <div style={{ marginTop: '6mm', fontSize: '3.8mm', color: '#555b66' }}>has successfully completed</div>
        <div style={{ marginTop: '4mm', fontSize: '6.6mm', color: NAVY, lineHeight: 1.2 }}>{v.course}</div>
        <div style={{ marginTop: '4mm', fontSize: '3.6mm', color: '#555b66', lineHeight: 1.6 }}>
          a {dur ? `${dur} ` : ''}course in {v.department} at techcadd, {v.branch}{span ? `, ${span}` : ''}.
        </div>
      </div>

      <Signers list={v.signatures.course} style={{ left: '22mm', bottom: '22mm' }} />

      <div style={{ position: 'absolute', right: '24mm', bottom: '18mm', display: 'flex', gap: '4mm', alignItems: 'flex-end', textAlign: 'right', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ fontSize: '2.8mm', color: '#555b66', lineHeight: 1.6 }}>
          <div>Certificate no. <strong style={{ color: '#2b2f38' }}>{v.certNo}</strong></div>
          <div>Verify at:</div>
          <div style={{ color: '#1d4ed8', textDecoration: 'underline', maxWidth: '80mm', wordBreak: 'break-all' }}>{verifyUrl}</div>
          <div style={{ maxWidth: '80mm' }}>techcadd has confirmed the identity of this student and their completion of the course.</div>
        </div>
        <Qr qr={qr} size={20} />
      </div>
      {v.revoked && <Revoked />}
    </div>
  )
}

/** Project Certificate. */
function ProjectSheet({ v, qr, verifyUrl }: { v: CertData; qr: string; verifyUrl: string }) {
  const span = [fmtCertDate(v.joined), fmtCertDate(v.ended ?? v.issuedAt)].filter(Boolean).join(' – ')
  const dur = durationText(v.durationWeeks, v.hours)
  const facts: [string, string][] = [['Course', v.course], ['Department', v.department], ...(dur ? [['Duration', dur] as [string, string]] : []), ...(span ? [['Period', span] as [string, string]] : []), ['Branch', `techcadd, ${v.branch}`]]
  return (
    <div className="sheet">
      <svg className="art" viewBox="0 0 297 210" aria-hidden>
        {/* the side column, with a ribbon running down behind the seal */}
        <rect x={0} y={0} width={72} height={210} fill="#eef3f9" />
        <path d="M14,0 H58 V64 L36,76 L14,64 Z" fill={NAVY} />
        <rect x={0} y={74} width={72} height={10} fill="#3b4a7a" />
        <Seal cx={36} cy={34} r={19} color={NAVY} />
        {/* the security rosette on the right */}
        <g fill="none" stroke="#9db7e0" strokeWidth={0.13} opacity={0.5}>{rosette(205, 112, 70, 34, 72).map((d, i) => <path key={i} d={d} />)}</g>
        <g fill="none" stroke="#9db7e0" strokeWidth={0.13} opacity={0.4}>{rosette(205, 112, 40, 70, 48).map((d, i) => <path key={i} d={d} />)}</g>
        <circle cx={205} cy={112} r={14} fill="#fff" />
      </svg>

      <div style={{ position: 'absolute', left: 0, top: '75.6mm', width: '72mm', textAlign: 'center', color: '#fff', fontFamily: 'system-ui, sans-serif', fontWeight: 700, fontSize: '3.6mm', letterSpacing: '0.06em' }}>PROJECT CERTIFICATE</div>
      <div style={{ position: 'absolute', left: '8mm', top: '92mm', width: '58mm', fontFamily: 'system-ui, sans-serif', fontSize: '2.9mm', color: '#273049', lineHeight: 1.45 }}>
        {facts.map(([k, val]) => <div key={k} style={{ marginBottom: '2.4mm' }}><div style={{ fontWeight: 700 }}>{k}</div><div>{val}</div></div>)}
        {v.modules.length > 0 && (
          <div><div style={{ fontWeight: 700 }}>{v.toolsLabel ?? 'Modules'}</div>{v.modules.slice(0, 8).map((m) => <div key={m}>{m}</div>)}</div>
        )}
      </div>

      <div style={{ position: 'absolute', left: '84mm', top: '14mm', padding: '4mm 5mm', border: '0.3mm solid #e2e6ee', background: '#fff' }}>
        <img src="/tce-logo.png" alt="techcadd" style={{ display: 'block', width: '62mm' }} />
      </div>
      <div style={{ position: 'absolute', left: '84mm', top: '58mm', width: '175mm', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ fontSize: '3.4mm', color: '#4b5263' }}>{fmtCertDate(v.issuedAt)}</div>
        <div style={{ marginTop: '4mm', fontSize: '6.4mm', fontWeight: 700, color: '#2b2f38' }}>{v.name}</div>
        <div style={{ marginTop: '2mm', fontSize: '3.4mm', color: '#4b5263', maxWidth: '110mm' }}>has successfully completed the project work of the course</div>
        <div style={{ marginTop: '5mm', fontSize: '9.5mm', fontWeight: 800, color: '#1f2433', lineHeight: 1.15, maxWidth: '120mm' }}>{v.course}</div>
        <div style={{ marginTop: '6mm', fontSize: '3.3mm', color: '#4b5263', lineHeight: 1.6, maxWidth: '112mm' }}>
          Students who earn the techcadd Project Certificate have planned, built and presented a practical project using the skills of this course,
          under the guidance of their techcadd trainers. The project was reviewed and approved before this certificate was issued.
        </div>
      </div>

      <Signers list={v.signatures.project} style={{ left: '84mm', bottom: '22mm' }} />
      <div style={{ position: 'absolute', left: '84mm', bottom: '12mm', width: '95mm', fontFamily: 'system-ui, sans-serif', fontSize: '2.1mm', color: '#6b7280', lineHeight: 1.45 }}>
        This certificate is issued by techcadd, {v.branch}, for project work done during the course named above. It does not confer a university degree or academic credit.
      </div>
      <div style={{ position: 'absolute', right: '14mm', bottom: '12mm', display: 'flex', gap: '3mm', alignItems: 'flex-end', fontFamily: 'system-ui, sans-serif', fontSize: '2.7mm', color: '#4b5263', lineHeight: 1.5 }}>
        <div>
          <div>Certificate no. <strong style={{ color: '#2b2f38' }}>{v.certNo}-P</strong></div>
          <div>Verify this certificate at:</div>
          <div style={{ color: '#1d4ed8', textDecoration: 'underline', maxWidth: '62mm', wordBreak: 'break-all' }}>{verifyUrl}</div>
        </div>
        <Qr qr={qr} size={18} />
      </div>
      {v.revoked && <Revoked />}
    </div>
  )
}
