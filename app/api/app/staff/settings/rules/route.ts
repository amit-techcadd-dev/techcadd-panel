import { updateRuleAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Settings → Business rules → change one rule (updateRuleAction: head office, within the rule's allowed
// range): { key, value }. It applies to every branch at once.
export const POST = staffRoute('Settings', async ({ req }) => {
  const b = await body(req)
  return unwrap(await updateRuleAction(typeof b.key === 'string' ? b.key : '', Number(b.value))) ?? null
})
