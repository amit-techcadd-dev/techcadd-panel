import { transitionRegistrationAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a registration → Active / On hold / Discontinued, as the panel's status buttons (transitionRegistrationAction:
// "Change status", a reason for on hold and discontinued, reactivating a discontinued one, or changing a completed one (reason needed too), needs "Approve / reactivate").
// Body: { to: 'active' | 'on_hold' | 'discontinued', note? }
export const POST = staffRoute<{ id: string }>('Registration', async ({ req, params }) => {
  const b = await body(req)
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null
  return unwrap(await transitionRegistrationAction({ registrationId: params.id, to: b.to as 'active' | 'on_hold' | 'discontinued', note }))
})
