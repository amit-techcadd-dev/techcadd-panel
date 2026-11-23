'use client'
import { Download, Printer } from 'lucide-react'

/** Print (or save as PDF from the print window), and with pdfHref a real PDF download (first: it is what works on a phone). */
export function PrintButton({ label = 'Print / Save as PDF', pdfHref }: { label?: string; pdfHref?: string }) {
  const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 42, padding: '10px 18px', borderRadius: 10, fontWeight: 600, cursor: 'pointer', fontSize: 14, textDecoration: 'none', boxSizing: 'border-box' }
  return (
    <div className="no-print" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
      {pdfHref && <a href={pdfHref} download style={{ ...btn, background: '#1d4ed8', color: '#fff', border: '1px solid #1d4ed8' }}><Download size={16} /> Download PDF</a>}
      <button type="button" onClick={() => window.print()} className="no-print" style={{ ...btn, background: pdfHref ? '#fff' : '#1d4ed8', color: pdfHref ? '#1d4ed8' : '#fff', border: '1px solid #1d4ed8' }}>
        <Printer size={16} /> {label}
      </button>
    </div>
  )
}
