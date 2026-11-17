import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { getEmployeeFile } from '@/modules/hr/file'

export const dynamic = 'force-dynamic'

// An employee's document. Login required (proxy.ts, which also sandboxes it); RLS decides: the person themselves, or
// "See personal details" in their branch. Anyone else gets "not found".
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor } = await getActor()
  const f = await withTenant(actor, (tx) => getEmployeeFile(tx, actor, id)).catch(() => null)
  if (!f) return new Response('Not found', { status: 404 })
  const download = new URL(req.url).searchParams.has('download') || f.mime === 'application/pdf'
  return new Response(new Uint8Array(f.data), {
    headers: {
      'Content-Type': f.mime,
      'Content-Length': String(f.sizeBytes),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
}
