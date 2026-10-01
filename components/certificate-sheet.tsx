import { PrintButton } from '@/components/print-button'

// Three looks. Which one a certificate gets is picked "at random" from its own hash, so it is
// different from one certificate to the next but never changes for the same certificate.
export const THEMES = [
  { name: 'Classic Gold', bg: '#fffdf5', frame: '#b8892b', accent: '#8a6414', ink: '#2b2110', ribbon: '#b8892b', font: 'Georgia, "Times New Roman", serif' },
  { name: 'Royal Blue', bg: '#f6f9ff', frame: '#1e3a8a', accent: '#1d4ed8', ink: '#0f1d44', ribbon: '#1e3a8a', font: '"Palatino Linotype", Palatino, Georgia, serif' },
  { name: 'Emerald', bg: '#f5fbf7', frame: '#0f766e', accent: '#047857', ink: '#0b2e2a', ribbon: '#0f766e', font: 'Cambria, Georgia, serif' },
] as const


export type CertData = { name: string; course: string; branch: string; certNo: string; issuedAt: string; revoked: boolean }

export function CertificateSheet({ v, hash, qr, verifyUrl }: { v: CertData; hash: string; qr: string; verifyUrl: string }) {
  const t = THEMES[parseInt(hash.slice(0, 2), 16) % THEMES.length]
  const issued = new Date(v.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <main style={{ background: '#e5e7eb', minHeight: '100vh', padding: '20px 12px', display: 'grid', justifyItems: 'center', gap: 16 }}>
      <style>{`
        @page { size: A4 landscape; margin: 0 }
        @media print { html, body { background: #fff !important } main { padding: 0 !important; background: #fff !important } .no-print { display: none !important } .sheet { box-shadow: none !important } }
        .sheet { width: 297mm; height: 210mm; max-width: 100%; }
      `}</style>
      <PrintButton pdfHref={`/verify/${hash}/certificate/pdf`} />
      <div className="sheet" style={{ position: 'relative', background: t.bg, boxShadow: '0 10px 40px #0003', fontFamily: t.font, color: t.ink, boxSizing: 'border-box', padding: '10mm', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: '8mm', border: `2.5mm double ${t.frame}` }} />
        <div style={{ position: 'absolute', inset: '17mm', border: `0.4mm solid ${t.frame}`, opacity: 0.6 }} />
        {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => (
          <div key={`${x}${y}`} style={{ position: 'absolute', [x ? 'right' : 'left']: '11mm', [y ? 'bottom' : 'top']: '11mm', width: '14mm', height: '14mm', border: `0.8mm solid ${t.accent}`, borderRadius: x === y ? '0 50% 0 50%' : '50% 0 50% 0' } as React.CSSProperties} />
        ))}

        <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', padding: '12mm 26mm 20mm', textAlign: 'center' }}>
          <div>
            <div style={{ letterSpacing: '0.35em', fontSize: '4mm', color: t.accent, fontWeight: 700 }}>TECHCADD</div>
            <div style={{ fontSize: '3mm', letterSpacing: '0.25em', color: t.accent, opacity: 0.8, marginTop: '1mm' }}>INSTITUTE OF TECHNOLOGY</div>
          </div>

          <div>
            <h1 style={{ margin: 0, fontSize: '13mm', fontWeight: 400, letterSpacing: '0.04em', color: t.frame }}>Certificate</h1>
            <div style={{ fontSize: '4.5mm', letterSpacing: '0.3em', color: t.accent, marginTop: '1mm' }}>OF COMPLETION</div>
          </div>

          <div>
            <div style={{ fontSize: '4.2mm', fontStyle: 'italic', opacity: 0.85 }}>This is to certify that</div>
            <div style={{ fontSize: '11mm', margin: '2mm 0', borderBottom: `0.5mm solid ${t.frame}`, padding: '0 10mm 1mm', display: 'inline-block', minWidth: '120mm', fontStyle: 'italic' }}>{v.name}</div>
            <div style={{ fontSize: '4.2mm', fontStyle: 'italic', opacity: 0.85 }}>has successfully completed the course</div>
            <div style={{ fontSize: '7mm', fontWeight: 700, margin: '1.5mm 0', color: t.ink }}>{v.course}</div>
            <div style={{ fontSize: '4mm', opacity: 0.8 }}>at Techcadd, {v.branch}</div>
          </div>

          <div style={{ width: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <div style={{ textAlign: 'left', fontSize: '3.4mm', lineHeight: 1.7 }}>
              <div><span style={{ opacity: 0.65 }}>Certificate no.</span> <strong>{v.certNo}</strong></div>
              <div><span style={{ opacity: 0.65 }}>Issued on</span> <strong>{issued}</strong></div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ width: '20mm', height: '20mm', borderRadius: '50%', background: t.ribbon, color: '#fff', display: 'grid', placeItems: 'center', fontSize: '3mm', letterSpacing: '0.1em', boxShadow: `0 0 0 1.2mm ${t.bg}, 0 0 0 1.6mm ${t.ribbon}` }}>
                <span>VERIFIED<br />AWARD</span>
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '3mm' }}>
              <div style={{ width: '20mm', height: '20mm', marginLeft: 'auto' }} dangerouslySetInnerHTML={{ __html: qr }} />
              <div style={{ opacity: 0.7, marginTop: '1mm' }}>Scan to verify</div>
            </div>
          </div>
        </div>

        {v.revoked && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
            <div style={{ transform: 'rotate(-20deg)', fontSize: '38mm', fontWeight: 800, color: '#dc2626', opacity: 0.22, border: '2mm solid #dc2626', padding: '0 10mm', letterSpacing: '0.1em' }}>REVOKED</div>
          </div>
        )}
      </div>
      <div className="no-print" style={{ fontSize: 12, color: '#6b7280' }}>Design: {t.name} · Verify: {verifyUrl}</div>
    </main>
  )
}
