export const dynamic = 'force-dynamic'
import { notFound } from 'next/navigation'
import { IdCard } from '@/components/id-card'
import { appOrigin, qrSvg } from '@/lib/app-url'
import { CARD } from '@/lib/id-card'
import { openIdCard } from '@/modules/registrations/id-card'

// The student membership (ID) card of one registration, made from what was entered at registration: front and back,
// ready to print on a card printer or download as a PDF. Opened from the registrations table and right after a
// registration is saved, and by the student from their portal (their own card only).
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const card = await openIdCard(id)
  if (!card) notFound()
  const origin = await appOrigin()
  const [verifyQr, followQr] = await Promise.all([qrSvg(`${origin}${CARD.verifyPath}`, '#16246e'), qrSvg(CARD.followUrl, '#16246e')])
  return <IdCard backHref={card.student ? '/?tab=documents' : '/registrations'} pdfHref={`/registrations/${id}/id-card/pdf`} verifyQr={verifyQr} followQr={followQr} v={card.v} />
}
