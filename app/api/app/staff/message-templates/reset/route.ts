import { resetTemplateAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Message Templates → back to what it falls back on: { key } (resetTemplateAction: a branch's own version
// goes back to head office's default; head office's default back to the built-in words).
export const POST = staffRoute('Message Templates', async ({ req }) => {
  const b = await body(req)
  return unwrap(await resetTemplateAction(typeof b.key === 'string' ? b.key : '')) ?? null
})
