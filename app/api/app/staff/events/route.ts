import { saveEventAction } from '@/app/event-actions'
import { withTenant } from '@/lib/db/withTenant'
import { listEvents, type EventInput } from '@/modules/events/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Seminars & Workshops (app/(panel)/events): the branch's events (head office: every branch's), newest
// first, with how many signed up, passed and got a certificate, and whether each is taking sign-ups; what this person
// may do (make one, change one, delete one nobody has signed up for yet).
export const GET = staffRoute('Seminars & Workshops', async ({ ctx: { actor, ok, isSuper } }) => {
  const events = await withTenant(actor, (tx) => listEvents(tx, actor))
  return plain({
    events, showBranch: isSuper && !actor.branchId,
    can: { create: ok('create', 'event'), update: ok('update', 'event'), delete: ok('delete', 'event') },
  })
})

// Staff app → New event (app/(panel)/events/new): the panel's own save step (saveEventAction, same checks). The body is
// the panel form's EventInput: kind, title, description, startsAt / endsAt / closesAt (ISO), mode, venue, speaker,
// askMobile, askOrg, hasQuiz, quiz [{ q, options, answer }], passPercent, quizMinutes, certificate, certFor, designId,
// collegeId, collegeLeads. Returns the new event's id.
export const POST = staffRoute('Seminars & Workshops', async ({ req }) => {
  const b = await body(req)
  return { id: unwrap(await saveEventAction(null, b as unknown as EventInput)) }
})
