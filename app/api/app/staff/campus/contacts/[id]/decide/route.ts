import { decideContactAction } from '@/app/campus-actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const ACTIONS = ['approve', 'reject', 'block'] as const

// Staff app → a college login: Approve / Verify / Switch on, Turn down (with the reason they are e-mailed) or Block:
// { action: 'approve' | 'reject' | 'block', reason } (decideContactAction). Returns { name, email, collegeId, mail }:
// mail 'sent' | 'off' | 'failed' says whether the welcome e-mail went.
export const POST = staffRoute<{ id: string }>('Campus Connect', async ({ req, params }) => {
  const b = await body(req)
  const action = ACTIONS.find((a) => a === b.action)
  if (!action) throw new AppError(400, 'Choose approve, turn down or block', 'bad_request')
  return unwrap(await decideContactAction(params.id, action, typeof b.reason === 'string' ? b.reason : undefined)) ?? null
})
