import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { getTaskFile } from '@/modules/hr/tasks'

export const dynamic = 'force-dynamic'

// A task's file. Login required (proxy.ts, which also sandboxes it); RLS decides: whoever sees the task.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor } = await getActor()
  const f = await withTenant(actor, (tx) => getTaskFile(tx, id)).catch(() => null)
  if (!f) return new Response('Not found', { status: 404 })
  const download = new URL(req.url).searchParams.has('download')
  const data = new Uint8Array(f.data)
  const common = {
    'Content-Type': f.mime,
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    'Accept-Ranges': 'bytes',
  }
  // a voice note: the player asks for parts of it (Safari / iPhone will not play audio without this)
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '')
  if (range && (range[1] || range[2])) {
    const size = data.length
    let start = range[1] ? Number(range[1]) : size - Number(range[2])
    let end = range[1] && range[2] ? Number(range[2]) : size - 1
    start = Math.max(0, start); end = Math.min(size - 1, end)
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { ...common, 'Content-Range': `bytes */${size}` } })
    return new Response(data.subarray(start, end + 1), { status: 206, headers: { ...common, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` } })
  }
  return new Response(data, {
    headers: {
      'Content-Type': f.mime,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(f.sizeBytes),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
}
