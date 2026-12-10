import { resetLetterTemplateAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Letter Templates → Reset to standard: { kind, companyId } (resetLetterTemplateAction: the company's
// Standard back to the built-in wording; lettertemplate:update).
export const POST = staffRoute('Letter Templates', async ({ req }) => {
  const b = await body(req)
  return unwrap(await resetLetterTemplateAction(typeof b.kind === 'string' ? b.kind : '', typeof b.companyId === 'string' ? b.companyId : null)) ?? null
})
