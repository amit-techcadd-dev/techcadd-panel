import { appOrigin } from '@/lib/app-url'
import { withTenant } from '@/lib/db/withTenant'
import { CARD } from '@/lib/id-card'
import { idCardPdf } from '@/lib/id-card-pdf'
import { getDocument } from '@/modules/documents/service'
import { openIdCard } from '@/modules/registrations/id-card'

export const dynamic = 'force-dynamic'

// The ID card as a PDF download (the same rules as its page: a student only their own card).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const card = await openIdCard(id)
  if (!card) return new Response('Not found', { status: 404 })
  const { v, photoId, actor } = card
  // the photo under the person's own rights, as the page shows it; without it the card has the placeholder
  const photo = photoId ? await withTenant(actor, (tx) => getDocument(tx, actor, photoId)).catch(() => null) : null
  const pdf = await idCardPdf(v, { photo: photo?.data ?? null, verifyUrl: `${await appOrigin()}${CARD.verifyPath}` })
  const file = `ID card ${v.regNo} ${v.name}`.replace(/[^\w .-]+/g, '-').replace(/\s+/g, '-').slice(0, 120)
  return new Response(new Uint8Array(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${file}.pdf"`, 'Cache-Control': 'private, no-store' },
  })
}
