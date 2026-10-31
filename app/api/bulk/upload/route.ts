import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { KINDS, type Kind } from '@/lib/import/bulk-spec'
import { readSheet } from '@/lib/import/workbook'
import { uploadRows } from '@/modules/import/bulk'

export const dynamic = 'force-dynamic'
export const maxDuration = 300
const MAX_BYTES = 8 * 1024 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Bulk Upload (multipart: kind, file, check=1 to only check, branch=<id> for head office). A route handler, not a
// server action, so a big sheet fits. Same-origin only, as /api/documents.
export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  if (Number(req.headers.get('content-length') ?? Infinity) > MAX_BYTES + 64 * 1024) return Response.json({ ok: false, error: 'The file must be 8 MB or smaller' }, { status: 413 })
  const { actor: me } = await getActor()
  try {
    const fd = await req.formData()
    const kind = String(fd.get('kind') ?? '') as Kind
    if (!Object.hasOwn(KINDS, kind)) return Response.json({ ok: false, error: 'Choose what to upload' }, { status: 400 })
    const file = fd.get('file')
    if (!(file instanceof File) || !file.size) return Response.json({ ok: false, error: 'Choose the filled-in file' }, { status: 400 })
    const branch = String(fd.get('branch') ?? '')
    if (me.role === 'super_admin' && !UUID.test(branch) && !KINDS[kind].anyBranch) return Response.json({ ok: false, error: 'Pick the branch to upload into' }, { status: 400 })
    const actor = me.role === 'super_admin' ? { ...me, branchId: UUID.test(branch) ? branch : null } : me
    const sheet = readSheet(Buffer.from(await file.arrayBuffer()))
    if (sheet.length < 2) return Response.json({ ok: false, error: 'The file has no rows under the headers' }, { status: 400 })
    const check = fd.get('check') === '1'
    const report = await withTenant(actor, (tx) => uploadRows(tx, actor, kind, sheet, check))
    if (!check && report.created) revalidatePath('/', 'layout')
    return Response.json({ ok: true, report })
  } catch (e) {
    return Response.json({ ok: false, error: userMessage(e, 'The file could not be read') }, { status: 400 })
  }
}
