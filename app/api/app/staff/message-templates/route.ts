import { saveTemplateAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { canEditTemplates, templatesForEditor } from '@/modules/templates/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Message Templates (as app/(panel)/message-templates): the words of the birthday e-mail and card, the
// help desk, certificate, trainer and campus e-mails, each with its {{placeholders}} and where the words in use come
// from, and the ready-made announcements. Head office with no branch picked edits the default for every branch;
// inside a branch, that branch's own version. can.edit: template:update (seeing is enough to read them).
export const GET = staffRoute('Message Templates', async ({ ctx: { actor, isSuper } }) => {
  const d = await withTenant(actor, (tx) => templatesForEditor(tx, actor))
  return plain({ ...d, isSuper, can: { edit: canEditTemplates(actor) } })
})

// Staff app → Message Templates → Save: { key, subject, body } (saveTemplateAction: for the branch being worked in,
// or head office's default with none picked).
export const POST = staffRoute('Message Templates', async ({ req }) => {
  const b = await body(req)
  const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  return unwrap(await saveTemplateAction({ key: str('key'), subject: str('subject'), body: str('body') })) ?? null
})
