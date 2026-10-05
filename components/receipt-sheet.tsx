import { PrintButton } from '@/components/print-button'
import { inr, rupeesInWords } from '@/lib/money'
import { paymentChannel } from '@/modules/fees/plan'
import type { ReceiptView } from '@/modules/fees/service'

export function ReceiptSheet({ r, qr, verifyUrl }: { r: ReceiptView; qr: string; verifyUrl: string }) {
  // An online payment gets an e-receipt (made by the system, valid without a signature); cash and cheques a receipt that is signed.
  const channel = paymentChannel(r.mode)
  const online = channel === 'online'
  const date = new Date(r.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
  const row = (k: string, v: React.ReactNode, strong = false) => (
    <tr><td style={{ padding: '5px 0', color: '#6b7280', width: '38%' }}>{k}</td><td style={{ padding: '5px 0', fontWeight: strong ? 700 : 500 }}>{v}</td></tr>
  )
  return (
    <main style={{ background: '#e5e7eb', minHeight: '100vh', padding: '20px 12px', display: 'grid', justifyItems: 'center', gap: 16, fontFamily: 'system-ui, sans-serif' }}>
      <style>{`
        @page { size: A5 landscape; margin: 8mm }
        .sheet { position: relative; overflow: hidden; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .sheet > * { position: relative; }
        .sheet table { min-width: 0; } /* the two columns sit side by side inside the sheet */
        .rc-mark { position: absolute !important; inset: 0; display: grid; place-items: center; pointer-events: none; }
        .rc-mark span { transform: rotate(-24deg); font-size: 58px; font-weight: 900; letter-spacing: .08em; color: #dc2626; opacity: .09; white-space: nowrap; border: 5px solid #dc2626; padding: 4px 22px; border-radius: 10px; }
        @media print { html, body { background: #fff !important } main { padding: 0 !important; background: #fff !important } .no-print { display: none !important } .sheet { box-shadow: none !important; border: 1px solid #999 !important } }
      `}</style>
      <PrintButton label="Print receipt" pdfHref={`/receipts/${encodeURIComponent(r.receiptNo)}/pdf`} />
      <div className="sheet" style={{ width: 'min(210mm, 100%)', background: '#fff', boxShadow: '0 10px 40px #0002', padding: '10mm', boxSizing: 'border-box', color: '#111827', fontSize: 13 }}>
        <div className="rc-mark" aria-hidden><span>NON-REFUNDABLE</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #111827', paddingBottom: 10 }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: '.02em' }}>TECHCADD</div>
            <div style={{ fontWeight: 600 }}>{r.branchName}</div>
            {r.branchAddress && <div style={{ color: '#6b7280', maxWidth: 320 }}>{r.branchAddress}</div>}
            <div style={{ color: '#6b7280' }}>{[r.branchPhone && `Ph: ${r.branchPhone}`, r.gstin && `GSTIN: ${r.gstin}`].filter(Boolean).join('  ·  ')}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{online ? 'E-RECEIPT' : 'FEE RECEIPT'}</div>
            <div style={{ display: 'inline-block', margin: '2px 0 4px', padding: '2px 8px', borderRadius: 4, background: online ? '#dbeafe' : '#f3f4f6', color: online ? '#1d4ed8' : '#374151', fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em' }}>{online ? 'ONLINE PAYMENT' : channel === 'cheque' ? 'OFFLINE · CHEQUE / DRAFT' : 'OFFLINE · CASH'}</div>
            <div>No. <strong>{r.receiptNo}</strong></div>
            <div>Date: <strong>{date}</strong></div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 24, marginTop: 12 }}>
          <table style={{ flex: 1, borderCollapse: 'collapse' }}>
            <tbody>
              {row('Received from', r.studentName, true)}
              {row('Registration ID', r.regNo)}
              {row('Course', r.course)}
              {row('Contact', r.phone)}
              {row('Mode of payment', r.mode)}
              {r.txnRef && row(online ? 'Transaction / UTR no.' : channel === 'cheque' ? 'Cheque / draft no.' : 'Slip no.', r.txnRef)}
            </tbody>
          </table>
          <table style={{ flex: 1, borderCollapse: 'collapse' }}>
            <tbody>
              {row('Total course fee', inr(r.charged))}
              {r.discounted > 0 && row('Discount', '− ' + inr(r.discounted))}
              {row('Paid till date', inr(r.paidToDate))}
              {row('Balance after this payment', r.balanceAfter > 0 ? inr(r.balanceAfter) : 'Nil — fully paid', true)}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: 12, padding: '10px 14px', background: '#f3f4f6', borderRadius: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ color: '#6b7280', fontSize: 11 }}>Amount received</div>
            <div style={{ fontSize: 24, fontWeight: 800 }}>{inr(r.amount)}</div>
            <div style={{ fontSize: 11, fontStyle: 'italic' }}>{rupeesInWords(r.amount)}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ width: 64, height: 64 }} dangerouslySetInnerHTML={{ __html: qr }} />
            <div style={{ fontSize: 9, color: '#6b7280' }}>Scan to verify</div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 26, fontSize: 11, color: '#6b7280' }}>
          <div>Received by: {r.receivedBy ?? '—'}<br /><strong style={{ color: '#b91c1c' }}>Fees once paid are non-refundable and non-transferable.</strong>{channel === 'cheque' && <><br />Subject to the cheque / draft being cleared.</>}</div>
          {online
            ? <div style={{ textAlign: 'right', maxWidth: 260 }}>This is a computer-generated e-receipt for an online payment.<br />It is valid without a signature; scan the code to verify it.</div>
            : <div style={{ textAlign: 'center' }}><div style={{ borderTop: '1px solid #111827', width: 150, paddingTop: 4, color: '#111827' }}>Authorised signatory</div></div>}
        </div>
      </div>
      <div className="no-print" style={{ fontSize: 11, color: '#6b7280' }}>{verifyUrl}</div>
    </main>
  )
}
