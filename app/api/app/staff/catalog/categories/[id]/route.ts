import { removeRecordAction, updateCategoryAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const opt = (v: unknown) => (typeof v === 'string' ? v : null)

// Staff app → Course Categories → edit a category: { name, remark, headName, isActive } (updateCategoryAction: head
// office any; a branch only its own while it still waits for approval; “In use” is head office's).
export const PATCH = staffRoute<{ id: string }>('Course Categories', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await updateCategoryAction(params.id, { name: opt(b.name) ?? '', remark: opt(b.remark), headName: opt(b.headName), ...(typeof b.isActive === 'boolean' ? { isActive: b.isActive } : {}) })) ?? null
})

// Staff app → Course Categories → remove a category with no courses (removeRecordAction 'department', as the panel's
// Delete): it goes to the Recycle Bin.
export const DELETE = staffRoute<{ id: string }>('Course Categories', async ({ params }) => unwrap(await removeRecordAction('department', params.id)) ?? null)
