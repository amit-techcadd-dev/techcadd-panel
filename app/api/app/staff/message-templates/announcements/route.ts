import { saveAnnouncementTemplateAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Message Templates → a ready-made announcement, added (no id) or changed: { id?, title, body }
// (saveAnnouncementTemplateAction: head office with no branch picked: for every branch; a branch only its own).
export const POST = staffRoute('Message Templates', async ({ req }) => {
  const b = await body(req)
  const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  return unwrap(await saveAnnouncementTemplateAction({ id: str('id') || null, title: str('title'), body: str('body') })) ?? null
})
