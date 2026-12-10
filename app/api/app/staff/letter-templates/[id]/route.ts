import { deleteLetterTemplateAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Letter Templates → Delete template (a named one; the Standard is reset, never deleted):
// deleteLetterTemplateAction (lettertemplate:delete). Interns who used it get the Standard; issued letters keep their
// wording; the template stays 30 days in the Recycle Bin.
export const DELETE = staffRoute<{ id: string }>('Letter Templates', async ({ params }) => unwrap(await deleteLetterTemplateAction(params.id)) ?? null)
