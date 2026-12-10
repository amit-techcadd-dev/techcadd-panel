import { queryRegistrationsAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { registrationDetails } from '@/modules/registrations/service'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { needPage } from '../access'

export const dynamic = 'force-dynamic'

// Staff app → Request Transfer / Request Class → find the student: the registrations the panel's picker lists
// (name, phone or registration ID). ?q=, or ?id= for the one registration the request is opened from.
export const GET = staffRoute(null, async ({ ctx, url }) => {
  needPage(ctx, 'Transfers', 'Shared Students')
  const id = url.searchParams.get('id')
  if (id) {
    const r = await withTenant(ctx.actor, (tx) => registrationDetails(tx, ctx.actor, id))
    if (!r) throw new AppError(404, 'This registration was not found.', 'not_found')
    return plain([{ id: r.id, branchId: '', regNo: r.regNo, name: r.name, phone: r.phone, course: r.course, status: r.status }])
  }
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const r = unwrap(await queryRegistrationsAction({ q: q || undefined }, 0))
  return plain((r?.rows ?? []).map((x) => ({ id: x.id, branchId: x.branchId, regNo: x.regNo, name: x.name, phone: x.phone, course: x.course, status: x.status })))
})
