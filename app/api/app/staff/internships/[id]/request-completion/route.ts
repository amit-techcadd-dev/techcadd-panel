import { requestCompletionAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Request the completion certificate, with the work done (as the panel's form): { domain, skills, project }
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx: { modules }, params }) => {
  if (!modules.includes('Internship Requests') && !modules.includes('Internship Complete')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const b = await body(req)
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  unwrap(await requestCompletionAction(params.id, { domain: str(b.domain), skills: str(b.skills), project: str(b.project) }))
})
