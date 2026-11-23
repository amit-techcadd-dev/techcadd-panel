import { letterPdf } from '@/lib/letter-pdf'
import { longDate } from '@/lib/letters/render'
import { openLetter } from '@/modules/letters/open'

export const dynamic = 'force-dynamic'

// The internship letter as a PDF download (the same rules as its page: a student only their own issued letters).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params
  const o = await openLetter(id, kind)
  if (!o) return new Response('Not found', { status: 404 })
  const { l } = o
  const what = l.kind === 'internship_offer' ? 'Selection letter' : 'Completion letter'
  const pdf = await letterPdf({
    text: l.text, refNo: l.refNo, date: longDate((l.issuedAt ?? new Date().toISOString()).slice(0, 10)), draft: l.draft, cancelled: l.cancelled,
    letterhead: l.art.letterhead, sign: l.art.stamp, company: { name: l.art.name, legalName: l.art.legalName, contact: l.art.contact },
    title: `${what} ${l.refNo} - ${l.name}`,
  })
  const file = `${what} ${l.refNo} ${l.name}`.replace(/[^\w .-]+/g, '-').replace(/\s+/g, '-').slice(0, 120)
  return new Response(new Uint8Array(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${file}.pdf"`, 'Cache-Control': 'private, no-store' },
  })
}
