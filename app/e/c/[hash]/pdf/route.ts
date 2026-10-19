import { clientIpFrom } from '@/lib/client-ip'
import { underLimit } from '@/lib/redis'
import { appOrigin } from '@/lib/app-url'
import { designOps } from '@/lib/cert-design-ops'
import { layoutPdf } from '@/lib/pdf'
import { eventCertificate } from '@/modules/events/service'

export const dynamic = 'force-dynamic'

// The event certificate as a PDF: public, like its page.
export async function GET(req: Request, { params }: { params: Promise<{ hash: string }> }) {
  // each download draws a PDF: a few a minute is plenty for a person, so a script cannot keep the server busy
  if (!(await underLimit(`cert-pdf:${clientIpFrom(req.headers) ?? 'unknown'}`, 40, 600))) return new Response('Too many downloads: try again in a few minutes', { status: 429 })
  const hash = (await params).hash.toLowerCase()
  const c = await eventCertificate(hash)
  if (!c) return new Response('Not found', { status: 404 })
  const pdf = await layoutPdf(`Certificate ${c.certNo}`, designOps(c.design, c.values, `${await appOrigin()}/e/c/${hash}`), c.design.page === 'portrait')
  return new Response(new Uint8Array(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${c.certNo}.pdf"`, 'Cache-Control': 'no-store' },
  })
}
