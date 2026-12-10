import { withTenant } from '@/lib/db/withTenant'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { getTaskFile } from '@/modules/hr/tasks'

export const dynamic = 'force-dynamic'

// A task's file, sent as it is (RLS: whoever sees the task).
export const GET = staffRoute<{ id: string; fileId: string }>('Tasks', async ({ ctx: { actor }, params }) => {
  const f = await withTenant(actor, (tx) => getTaskFile(tx, params.fileId))
  if (!f || f.taskId !== params.id) throw new AppError(404, 'File not found', 'not_found')
  return fileResponse({ data: f.data, mime: f.mime, fileName: f.fileName })
})
