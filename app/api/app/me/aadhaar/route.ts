import { setMyAadhaarAction } from '@/app/actions'
import { appRoute, body, unwrap } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// { aadhaar }: the student adds their Aadhaar number (once; after that only the office changes it).
export const POST = appRoute(async ({ req }) => { unwrap(await setMyAadhaarAction(String((await body(req)).aadhaar ?? ''))) })
