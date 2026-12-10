import { setEventOpenAction } from '@/app/event-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → an event's Open / Close sign-ups button: { open: boolean } (setEventOpenAction; live on the public page at once).
export const POST = staffRoute<{ id: string }>('Seminars & Workshops', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await setEventOpenAction(params.id, b.open === true))
  return null
})
