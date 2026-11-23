export const dynamic = 'force-dynamic'
import { notFound } from 'next/navigation'
import { FitWidth } from '@/components/fit-width'
import { LetterSheet } from '@/components/letter-body'
import { PrintButton } from '@/components/print-button'
import { longDate } from '@/lib/letters/render'
import { openLetter } from '@/modules/letters/open'

export const metadata = { title: 'Letter | techcadd' }

// One internship letter on letterhead, ready to print, or to download as a PDF (./pdf): /letters/<intern>/internship_offer
// or /letters/<intern>/internship_completion. An issued letter shows its frozen text; otherwise a marked draft.
// A student opens their own letters from the portal, and only once issued (never a draft). On a phone the A4 pages
// are scaled to the screen.
export default async function Page({ params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params
  const o = await openLetter(id, kind)
  if (!o) notFound()
  const { l, student } = o
  return (
    <main className="lt-page">
      <style>{`@page { size: A4 portrait; margin: 0 } @media print { html, body { background: transparent !important } .no-print { display: none !important } .lt-page { padding: 0 !important; background: #fff !important } .lt-sheet { box-shadow: none !important; margin: 0 !important } }`}</style>
      <div className="no-print lt-bar"><a href={student ? '/?tab=documents' : l.kind === 'internship_offer' ? '/internships' : '/internship-complete'} className="filter-button">← Back</a><PrintButton label="Print" pdfHref={`/letters/${id}/${l.kind}/pdf`} /></div>
      <FitWidth width={794}>
        <LetterSheet text={l.text} refNo={l.refNo} date={longDate((l.issuedAt ?? new Date().toISOString()).slice(0, 10))} draft={l.draft} cancelled={l.cancelled} letterhead={l.art.letterhead} sign={l.art.stamp} />
      </FitWidth>
    </main>
  )
}
