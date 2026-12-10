import { acceptTransferAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { needPage, str } from '../../access'

export const dynamic = 'force-dynamic'

// { note?, samePerson? }: the branch the student moves to accepts; the student, their fees and login move.
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  needPage(ctx, 'Transfers', 'Student Requests')
  const b = await body(req)
  return plain(unwrap(await acceptTransferAction(params.id, str(b.note) || null, b.samePerson === true)) ?? null)
})
