import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { MAX_HR_FILE_BYTES, uploadEmployeeFile } from '@/modules/hr/file'

export const dynamic = 'force-dynamic'

// Upload one document to an employee's file (multipart: userId, label, file). "See personal details" (staff:pii) only.
// A route handler rather than a server action, so files up to 5 MB fit without raising the action body limit.
export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  const { actor } = await getActor()
  const len = Number(req.headers.get('content-length') ?? Infinity)
  if (len > MAX_HR_FILE_BYTES + 64 * 1024) return Response.json({ ok: false, error: 'Files must be 5 MB or smaller' }, { status: 413 })
  try {
    const fd = await req.formData()
    const file = fd.get('file')
    if (!(file instanceof File)) return Response.json({ ok: false, error: 'Choose a file' }, { status: 400 })
    const bytes = Buffer.from(await file.arrayBuffer())
    const f = await withTenant(actor, (tx) => uploadEmployeeFile(tx, actor, { userId: String(fd.get('userId') ?? ''), label: String(fd.get('label') ?? ''), fileName: file.name, bytes }))
    revalidatePath('/hr/employees'); revalidatePath('/my-hr')
    return Response.json({ ok: true, id: f.id })
  } catch (e) {
    return Response.json({ ok: false, error: userMessage(e, 'Upload failed') }, { status: 400 })
  }
}
