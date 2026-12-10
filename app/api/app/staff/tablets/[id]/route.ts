import { setDeviceAction } from '@/app/hr-face-actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const ACTIONS = ['approve', 'revoke', 'remove', 'password'] as const

// Staff app → Tablet Requests → a tablet: { action: 'approve' | 'revoke' | 'remove' | 'password' } (setDeviceAction,
// head office only). Accepting (or switching back on) and a new password send back the tablet's own login
// { email, password }, shown once; switching off or removing switches that login off.
export const POST = staffRoute<{ id: string }>('Tablet Requests', async ({ req, params }) => {
  const b = await body(req)
  const action = ACTIONS.find((a) => a === b.action)
  if (!action) throw new AppError(400, 'Say what to do: approve, revoke, remove or password', 'bad_request')
  return unwrap(await setDeviceAction(params.id, action)) ?? null
})
