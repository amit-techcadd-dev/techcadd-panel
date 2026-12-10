import { withTenant } from '@/lib/db/withTenant'
import { faceList } from '@/modules/hr/face'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Face Enrolment (as app/(panel)/hr/faces): every working employee and whether their face is saved, and
// when (head office: the branch picked in the app, or every branch). Only whether a face is saved goes out, never the
// face numbers. Saving a face needs the panel's face scan on an approved branch tablet, so the app only lists and removes.
export const GET = staffRoute('Face Enrolment', async ({ ctx: { actor, ok, isSuper } }) => {
  const people = await withTenant(actor, (tx) => faceList(tx, actor, { branchId: isSuper ? actor.branchId : null }))
  return plain({ people, isSuper, can: { remove: ok('update', 'staff') } })
})
