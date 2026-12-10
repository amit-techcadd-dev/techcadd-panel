import { withTenant } from '@/lib/db/withTenant'
import { leadCategoryMembers } from '@/modules/catalog/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: one lead category and everyone in it (random calls, leads, visited enquiries), by the panel's own
// service (app/(panel)/lead-categories/[id]). A member opens as a call or a lead in the app.
export const GET = staffRoute<{ id: string }>('Lead Categories', async ({ ctx, params }) => {
  const d = await withTenant(ctx.actor, (tx) => leadCategoryMembers(tx, params.id))
  if (!d) throw new AppError(404, 'Category not found', 'not_found')
  return plain({ ...d, canCalls: ctx.modules.includes('Random Call'), canLeads: ctx.modules.includes('Leads') || ctx.modules.includes('My Leads') })
})
