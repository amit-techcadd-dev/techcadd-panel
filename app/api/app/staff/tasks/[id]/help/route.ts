import { askTaskHelpAction } from '@/app/hr-task-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { note }: "Need help" (the person given the task); { note: null }: the giver marks it helped.
export const POST = staffRoute<{ id: string }>('Tasks', async ({ req, params }) => {
  const note = (await body(req)).note
  unwrap(await askTaskHelpAction(params.id, note === null ? null : String(note ?? '')))
})
