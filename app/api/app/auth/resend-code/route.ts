import { appPublicRoute, body } from '@/modules/portal/app-api'
import { appResendCode } from '@/modules/portal/app-auth'

export const dynamic = 'force-dynamic'

// Two-step sign-in: { challenge } -> a new code is mailed; use the new challenge from now on.
export const POST = appPublicRoute(async ({ req }) => appResendCode(String((await body(req)).challenge ?? '')))
