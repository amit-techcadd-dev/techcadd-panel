import { getActor } from '@/lib/auth/current'
import { contactOf, documentFile } from '@/modules/campus/service'

export const dynamic = 'force-dynamic'

// A Campus Connect document: for the staff with the tick, and a contact of its college (sandboxed by proxy.ts).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor, session } = await getActor()
  const contact = session.role === 'campus_contact' ? await contactOf(session.userId) : null
  const f = await documentFile({ actor, contact }, id).catch(() => null)
  if (!f) return new Response('Not found', { status: 404 })
  const disposition = `${f.mime === 'application/pdf' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`
  return new Response(new Uint8Array(f.data), { headers: { 'Content-Type': f.mime, 'Content-Disposition': disposition, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' } })
}
