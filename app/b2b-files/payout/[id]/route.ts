import { getActor } from '@/lib/auth/current'
import { partnerOf, payoutProof } from '@/modules/b2b/service'

export const dynamic = 'force-dynamic'

// The proof of a payout: for the B2B staff, and for the partner it was paid to (sandboxed by proxy.ts).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor, session } = await getActor()
  const partnerId = session.role === 'b2b_partner' ? (await partnerOf(session.userId))?.id ?? null : null
  const f = await payoutProof({ actor, partnerId }, id).catch(() => null)
  if (!f) return new Response('Not found', { status: 404 })
  const disposition = `${f.mime === 'application/pdf' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`
  return new Response(new Uint8Array(f.data), {
    headers: { 'Content-Type': f.mime, 'Content-Disposition': disposition, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' },
  })
}
