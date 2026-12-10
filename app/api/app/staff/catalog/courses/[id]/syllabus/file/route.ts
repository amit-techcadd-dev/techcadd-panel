import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { appOrigin } from '@/lib/app-url'
import { branchEmailBlock } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { alertSyllabusChange } from '@/modules/notifications/head-office-alert'
import { setSyllabusFile, syllabusFile } from '@/modules/teaching/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Courses → the course's syllabus file (PDF), sent as it is (as the panel's /api/syllabus/<course>).
export const GET = staffRoute<{ id: string }>('Courses', async ({ ctx: { actor }, params }) => {
  const f = await withTenant(actor, (tx) => syllabusFile(tx, params.id)).catch(() => null)
  if (!f) throw new AppError(404, 'File not found', 'not_found')
  return fileResponse({ data: f.data, mime: f.mime, fileName: f.file_name })
})

// Staff app → Courses → upload the syllabus file: multipart `file` (a PDF or a picture, 10 MB at most), as the panel's
// /api/teaching `what=syllabus` takes it (setSyllabusFile: head office's goes live; anyone else's waits for approval,
// and head office is told). A branch without its own e-mail set up cannot change anything, as in the panel.
export const POST = staffRoute<{ id: string }>('Courses', async ({ req, ctx: { actor }, params }) => {
  const blocked = await branchEmailBlock(actor)
  if (blocked) throw new AppError(409, blocked)
  if (Number(req.headers.get('content-length') ?? 0) > 11 * 1024 * 1024) throw new AppError(413, 'Files must be 10 MB or smaller')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the file as a form', 'bad_request')
  const f = fd.get('file')
  if (!(f instanceof File) || !f.size) throw new AppError(400, 'Choose the syllabus file')
  const r = await withTenant(actor, async (tx) => setSyllabusFile(tx, actor, params.id, { fileName: f.name, bytes: Buffer.from(await f.arrayBuffer()) }))
  if (r?.pending) { const origin = await appOrigin(); after(() => alertSyllabusChange(params.id, actor.userId, origin)) }
  revalidatePath('/', 'layout')
  return plain({ pending: !!r?.pending })
})
