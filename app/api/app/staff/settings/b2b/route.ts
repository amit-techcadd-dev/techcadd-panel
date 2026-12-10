import { saveB2bDefaultPctAction } from '@/app/b2b-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Settings → B2B commission: the default % partners earn on what their students pay ({ pct }, 0 to 100;
// saveB2bDefaultPctAction). A lead keeps the % it was sent with.
export const POST = staffRoute('Settings', async ({ req }) => {
  const b = await body(req)
  return unwrap(await saveB2bDefaultPctAction(Number(b.pct))) ?? null
})
