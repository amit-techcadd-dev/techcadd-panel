import { closeHelpAction } from '@/app/actions'
import { AppError, appRoute, body, unwrap } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// { outcome: 'done' | 'cancelled' }: the student closes their help request.
export const POST = appRoute<{ id: string }>(async ({ req, params }) => {
  const outcome = (await body(req)).outcome
  if (outcome !== 'done' && outcome !== 'cancelled') throw new AppError(400, "outcome must be 'done' or 'cancelled'", 'bad_request')
  unwrap(await closeHelpAction(params.id, outcome))
})
