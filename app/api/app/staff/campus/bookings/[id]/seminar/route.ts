import { runAsSeminarAction } from '@/app/campus-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a booking's "Run as seminar" (runAsSeminarAction): an event for this college with its QR sign-up link,
// in the branch serving it. Returns { eventId }; its quiz and certificate are set on Seminars & Workshops.
export const POST = staffRoute<{ id: string }>('Campus Connect', async ({ params }) => {
  return { eventId: unwrap(await runAsSeminarAction(params.id)) ?? null }
})
