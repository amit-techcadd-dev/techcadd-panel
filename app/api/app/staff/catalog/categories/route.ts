import { createCategoryAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { canRequestCategory, listCategories } from '@/modules/catalog/categories'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const opt = (v: unknown) => (typeof v === 'string' ? v : null)

// Staff app → Course Categories (as app/(panel)/course-categories): every category with its remark, head (whose
// signature goes on certificates), whether that signature is uploaded, its courses and its approval state; branch
// admins ask for one and head office approves. `can`: add (or ask for) a category, approve, edit, remove.
export const GET = staffRoute('Course Categories', async ({ ctx: { actor, isSuper } }) => {
  const rows = await withTenant(actor, (tx) => listCategories(tx, actor))
  return plain({ rows, isSuper, can: { add: canRequestCategory(actor) && (isSuper || !!actor.branchId), approve: isSuper, remove: isSuper } })
})

// Staff app → Add (or ask for) a category: { name, remark, headName } (createCategoryAction). Head office's is
// approved at once; a branch's waits for head office ({ pending: true }). Returns { id, pending }.
export const POST = staffRoute('Course Categories', async ({ req }) => {
  const b = await body(req)
  return unwrap(await createCategoryAction({ name: opt(b.name) ?? '', remark: opt(b.remark), headName: opt(b.headName) }))
})
