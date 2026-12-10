import { issueCompletionAction } from '@/app/actions'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Issue the completion certificate: the panel's own step (a manager's, checked by the service).
export const POST = staffRoute<{ id: string }>(null, async ({ ctx: { modules }, params }) => {
  if (!modules.includes('Internship Requests') && !modules.includes('Internship Complete')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  unwrap(await issueCompletionAction(params.id))
})
