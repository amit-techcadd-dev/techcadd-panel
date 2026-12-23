import { getActor } from '@/lib/auth/current'
import { feeSheetFile, partnerOf } from '@/modules/b2b/service'

export const dynamic = 'force-dynamic'

// A partner's fee sheet: for the B2B staff, and for the partner it belongs to. A PDF opens in the browser (the portal
// shows it on the page, so it may be framed by this site only); a Word file downloads. ?download=1 always downloads.
// Only PDFs and .docx files are ever stored (checked by their first bytes on upload).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor, session } = await getActor()
  const partnerId = session.role === 'b2b_partner' ? (await partnerOf(session.userId))?.id ?? null : null
  const f = await feeSheetFile({ actor, partnerId }, id).catch(() => null)
  if (!f) return new Response('Not found', { status: 404 })
  const inline = f.mime === 'application/pdf' && new URL(req.url).searchParams.get('download') !== '1'
  return new Response(new Uint8Array(f.data), {
    headers: {
      'Content-Type': f.mime, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Cache-Control': 'private, no-store',
    },
  })
}
