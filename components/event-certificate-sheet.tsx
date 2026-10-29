import { CERT_FONT_FACES, LayoutSheet, SHEET_CSS } from '@/components/certificate-sheet'
import { PrintButton } from '@/components/print-button'
import type { CertOp } from '@/lib/cert-course'

// A certificate made from a design (Certificate Designs): the participant's own page (/e/c/<hash>) and the design's
// print preview. A4 in the design's direction, drawn from the same ops as its PDF.
export function DesignCertificateSheet({ ops, portrait, label, pdfHref, note }: { ops: CertOp[]; portrait: boolean; label: string; pdfHref?: string; note?: React.ReactNode }) {
  return (
    <main className="cert-page">
      <style>{`
        @page { size: A4 ${portrait ? 'portrait' : 'landscape'}; margin: 0 }
        ${SHEET_CSS}
        ${CERT_FONT_FACES}
        .sheet svg.course text { font-kerning: none; text-rendering: geometricPrecision }
      `}</style>
      <div className="no-print" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
        <PrintButton pdfHref={pdfHref} />
      </div>
      <LayoutSheet ops={ops} revoked={false} label={label} portrait={portrait} />
      {note && <div className="no-print cert-note">{note}</div>}
    </main>
  )
}
