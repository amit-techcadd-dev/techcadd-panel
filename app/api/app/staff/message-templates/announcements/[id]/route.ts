import { deleteAnnouncementTemplateAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Message Templates → remove a ready-made announcement (deleteAnnouncementTemplateAction: a branch only
// its own; it goes to the Recycle Bin).
export const DELETE = staffRoute<{ id: string }>('Message Templates', async ({ params }) => unwrap(await deleteAnnouncementTemplateAction(params.id)) ?? null)
