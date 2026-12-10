import { saveLetterTemplateAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Letter Templates → Save: { kind, id (null = the company's Standard), body, name (a named template's),
// companyId } (saveLetterTemplateAction: lettertemplate:update; unknown {{variables}} and too short / long are refused).
export const POST = staffRoute('Letter Templates', async ({ req }) => {
  const b = await body(req)
  const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  return unwrap(await saveLetterTemplateAction(str('kind'), str('id') || null, str('body'), typeof b.name === 'string' ? b.name : undefined, str('companyId') || null)) ?? null
})
