export const dynamic = 'force-dynamic'
import { notFound } from 'next/navigation'
import { LetterSheet } from '@/components/letter-body'
import { PrintButton } from '@/components/print-button'
import { withTenant } from '@/lib/db/withTenant'
import { longDate } from '@/lib/letters/render'
import { requirePage } from '@/lib/panel/base'
import { letterFor } from '@/modules/letters/service'

// One internship letter on letterhead, ready to print or save as PDF: /letters/<intern>/internship_offer or
// /letters/<intern>/internship_completion. An issued letter shows its frozen text; otherwise a marked draft.
export default async function Page({ params }: { params: Promise<{ id: string; kind: string }> }) {
  const { actor } = await requirePage('Internship Requests')
  const { id, kind } = await params
  const l = await withTenant(actor, (tx) => letterFor(tx, actor, id, kind).catch(() => null))
  if (!l) notFound()
  return (
    <main className="lt-page">
      <style>{`@page { size: A4 portrait; margin: 0 } @media print { html, body { background: transparent !important } .no-print { display: none !important } .lt-page { padding: 0 !important; background: #fff !important } .lt-sheet { box-shadow: none !important; margin: 0 !important } }`}</style>
      <div className="no-print lt-bar"><a href={l.kind === 'internship_offer' ? '/internships' : '/internship-complete'} className="filter-button">← Back</a><PrintButton /></div>
      <LetterSheet text={l.text} refNo={l.refNo} date={longDate((l.issuedAt ?? new Date().toISOString()).slice(0, 10))} draft={l.draft} cancelled={l.cancelled} />
    </main>
  )
}
