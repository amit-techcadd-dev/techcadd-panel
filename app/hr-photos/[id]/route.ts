import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { getPhoto } from '@/modules/hr/attendance'

export const dynamic = 'force-dynamic'

// A kiosk picture taken at check-in / check-out. Login required; RLS decides (the person, their branch's HR with
// "See", head office), so anyone else simply gets "not found".
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor } = await getActor()
  const p = await withTenant(actor, (tx) => getPhoto(tx, actor, id)).catch(() => null)
  if (!p) return new Response('Not found', { status: 404 })
  return new Response(new Uint8Array(p.data), {
    headers: { 'Content-Type': p.mime, 'Content-Length': String(p.data.length), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' },
  })
}
