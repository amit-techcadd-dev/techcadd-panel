'use client'

export function PrintButton({ label = 'Print / Save as PDF' }: { label?: string }) {
  return (
    <button
      onClick={() => window.print()}
      className="no-print"
      style={{ padding: '10px 18px', borderRadius: 8, border: 0, background: '#1d4ed8', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: 14 }}
    >
      {label}
    </button>
  )
}
