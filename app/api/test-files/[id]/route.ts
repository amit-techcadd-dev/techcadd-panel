import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { testFile } from '@/modules/teaching/service'

export const dynamic = 'force-dynamic'

// A test's file (question paper, answer key…). The database decides who sees it: the test's branch, its trainer and
// the students of its batch; anyone else gets "not found".
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor } = await getActor()
  const f = await withTenant(actor, (tx) => testFile(tx, id)).catch(() => null)
  if (!f) return new Response('Not found', { status: 404 })
  return new Response(new Uint8Array(f.data), {
    headers: { 'Content-Type': f.mime, 'Content-Disposition': `${f.mime === 'application/pdf' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.file_name)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' },
  })
}
