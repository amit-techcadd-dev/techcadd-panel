import { approveCertificateAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Issue certificate (from either list, as on the panel's desk): the panel's own step, which also marks the
// course complete and tells the student. Returns the certificate number.
// Body (optional): { duration: 'course' | 'class' }: the length it prints, the course's or at the student's class hours.
export const POST = staffRoute<{ requestId: string }>(null, async ({ req, ctx: { modules }, params }) => {
  if (!modules.includes('Issue Certificate') && !modules.includes('Certificate Requests')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const b = await body(req).catch(() => ({} as Record<string, unknown>))
  const duration = b.duration === 'course' || b.duration === 'class' ? b.duration : undefined
  return { certNo: unwrap(await approveCertificateAction(params.requestId, duration)) ?? null }
})
