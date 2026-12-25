import { eq } from 'drizzle-orm'
import { updateCallAction } from '@/app/actions'
import { calls, persons } from '@/lib/db/schema'
import { withTenant } from '@/lib/db/withTenant'
import { callFollowUps, listCalls } from '@/modules/enquiries/service'
import type { UpdateCallInput } from '@/modules/enquiries/validators'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { UUID } from '../../shared'

export const dynamic = 'force-dynamic'

// Staff app: one random call, as the Random Call page's View dialog (components/calls-panel.tsx CallView): the row the
// list has (found through the list service itself by the caller's phone, so the same rules decide whether it can be
// seen), its follow-up calls, and the ticks for what can be done with it.
export const GET = staffRoute<{ id: string }>('Random Call', async ({ ctx, params }) => {
  if (!UUID.test(params.id)) throw new AppError(404, 'Call not found', 'not_found')
  const { actor, ok } = ctx
  const d = await withTenant(actor, async (tx) => {
    const [c] = await tx.select({ phone: persons.phone }).from(calls).leftJoin(persons, eq(persons.id, calls.personId)).where(eq(calls.id, params.id))
    if (!c) return null
    const rows = await listCalls(tx, actor, { query: { q: c.phone ?? undefined }, limit: 100 })
    const row = rows.find((r) => r.id === params.id)
    if (!row) return null
    return { row, followUps: await callFollowUps(tx, actor, row.id) }
  })
  if (!d) throw new AppError(404, 'Call not found', 'not_found')
  return plain({
    call: d.row, followUps: d.followUps,
    can: { edit: ok('update', 'call'), followup: ok('followup', 'call'), promote: ok('create', 'enquiry'), register: ok('create', 'registration') },
  })
})

// Edit a logged call (the panel's "Edit"): what was discussed, the outcome and the follow-up; not who called.
export const PATCH = staffRoute<{ id: string }>('Random Call', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await updateCallAction({ ...(b as Omit<UpdateCallInput, 'id'>), id: params.id }))
})
