import { revalidatePath } from 'next/cache'
import { withTenant } from '@/lib/db/withTenant'
import { AppError } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { addTaskFile, MAX_TASK_FILE_BYTES } from '@/modules/hr/tasks'

export const dynamic = 'force-dynamic'

// Attach one file to the task (multipart: file, and seconds for a voice note): a PDF, a picture or audio, 5 MB at most;
// anyone who sees the task (as app/api/task-files). Returns { id }.
export const POST = staffRoute<{ id: string }>('Tasks', async ({ req, ctx: { actor }, params }) => {
  const len = Number(req.headers.get('content-length') ?? 0)
  if (len > MAX_TASK_FILE_BYTES + 64 * 1024) throw new AppError(413, 'Files must be 5 MB or smaller')
  const fd = await req.formData().catch(() => null)
  const file = fd?.get('file')
  if (!fd || !(file instanceof File)) throw new AppError(400, 'Choose a file', 'bad_request')
  const bytes = Buffer.from(await file.arrayBuffer())
  const secs = Number(fd.get('seconds'))
  const f = await withTenant(actor, (tx) => addTaskFile(tx, actor, { taskId: params.id, fileName: file.name, bytes, voiceSecs: fd.get('seconds') === null || !Number.isFinite(secs) ? null : secs }))
  revalidatePath('/tasks')
  return { id: f.id }
})
