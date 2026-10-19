import { appOrigin } from '@/lib/app-url'
import { designOps } from '@/lib/cert-design-ops'
import { layoutPdf } from '@/lib/pdf'
import { eventCertificate } from '@/modules/events/service'

export const dynamic = 'force-dynamic'

// The event certificate as a PDF: public, like its page.
export async function GET(_req: Request, { params }: { params: Promise<{ hash: string }> }) {
  const hash = (await params).hash.toLowerCase()
  const c = await eventCertificate(hash)
  if (!c) return new Response('Not found', { status: 404 })
  const pdf = await layoutPdf(`Certificate ${c.certNo}`, designOps(c.design, c.values, `${await appOrigin()}/e/c/${hash}`), c.design.page === 'portrait')
  return new Response(new Uint8Array(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${c.certNo}.pdf"`, 'Cache-Control': 'no-store' },
  })
}
