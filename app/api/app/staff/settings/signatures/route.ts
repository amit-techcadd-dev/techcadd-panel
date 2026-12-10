import { setSignatureChoiceAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Settings → Certificates → which signatures the course completion certificate shows:
// { choice: 'both' | 'authorised' | 'instructor' } (setSignatureChoiceAction, the “Letters & certificates” tick).
export const POST = staffRoute('Settings', async ({ req }) => {
  const b = await body(req)
  return unwrap(await setSignatureChoiceAction(typeof b.choice === 'string' ? b.choice : '')) ?? null
})
