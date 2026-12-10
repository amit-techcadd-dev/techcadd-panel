import { removeRecordAction } from '@/app/actions'
import { saveEventAction } from '@/app/event-actions'
import { appOrigin, qrSvg } from '@/lib/app-url'
import { withTenant } from '@/lib/db/withTenant'
import { getEvent, type EventInput } from '@/modules/events/service'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f-]{36}$/i

// Staff app → one event (app/(panel)/events/[id]): its sign-up link and QR code (SVG), its figures, and who signed up
// with their score, certificate and whether it was e-mailed; what this person may do (open / close sign-ups, change
// it, issue or resend a certificate, make College Leads of those who signed up).
export const GET = staffRoute<{ id: string }>('Seminars & Workshops', async ({ ctx: { actor, ok }, params }) => {
  if (!UUID.test(params.id)) throw new AppError(404, 'Event not found', 'not_found')
  const d = await withTenant(actor, (tx) => getEvent(tx, actor, params.id))
  if (!d) throw new AppError(404, 'Event not found', 'not_found')
  const link = `${await appOrigin()}/e/${d.event.token}`
  return plain({ ...d, link, qr: await qrSvg(link, '#0f1437'), can: { update: ok('update', 'event'), makeLeads: ok('create', 'collegelead'), delete: ok('delete', 'event') } })
})

// Staff app → Edit event (app/(panel)/events/[id]/edit): saveEventAction with the event's id; the body as POST /events.
export const PATCH = staffRoute<{ id: string }>('Seminars & Workshops', async ({ req, params }) => {
  const b = await body(req)
  return { id: unwrap(await saveEventAction(params.id, b as unknown as EventInput)) }
})

// Staff app → delete an event (the list's delete button: removeRecordAction('event'), only while nobody has signed up).
export const DELETE = staffRoute<{ id: string }>('Seminars & Workshops', async ({ params }) => {
  unwrap(await removeRecordAction('event', params.id))
  return null
})
