import { requestCertificateAction } from '@/app/actions'
import { appRoute, unwrap } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// The student asks for their course certificate. Data: what still stands in the way (empty when nothing does).
export const POST = appRoute<{ registrationId: string }>(async ({ params }) => ({ reasons: unwrap(await requestCertificateAction(params.registrationId)) ?? [] }))
