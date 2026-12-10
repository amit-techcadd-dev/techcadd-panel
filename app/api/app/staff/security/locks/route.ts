import { clearLockAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Sign-in Security → lift a lock now (an account or an IP locked after wrong passwords): { key } as the
// list sends it (clearLockAction, the panel's "Lift now").
export const POST = staffRoute('Sign-in Security', async ({ req }) => {
  const b = await body(req)
  if (typeof b.key !== 'string' || !b.key) throw new AppError(400, 'Say which lock to lift', 'bad_request')
  return unwrap(await clearLockAction(b.key)) ?? null
})
