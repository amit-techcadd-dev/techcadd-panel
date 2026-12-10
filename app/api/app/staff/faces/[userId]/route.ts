import { removeFaceAction } from '@/app/hr-face-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Face Enrolment → Remove an employee's saved face (removeFaceAction, staff:update; a branch only its own
// employees). They then use a card until their face is saved again on the branch tablet.
export const DELETE = staffRoute<{ userId: string }>('Face Enrolment', async ({ params }) => unwrap(await removeFaceAction(params.userId)) ?? null)
