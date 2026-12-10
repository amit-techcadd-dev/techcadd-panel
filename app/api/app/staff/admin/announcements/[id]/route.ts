import { pinAnnouncementAction, removeAnnouncementAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Announcements → pin a notice to the top, or unpin it: { pinned: boolean } (pinAnnouncementAction).
export const PATCH = staffRoute<{ id: string }>('Announcements', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await pinAnnouncementAction(params.id, b.pinned === true)) ?? null
})

// Staff app → Announcements → take a notice down (removeAnnouncementAction: "Remove"; it goes to the Recycle Bin).
export const DELETE = staffRoute<{ id: string }>('Announcements', async ({ params }) => unwrap(await removeAnnouncementAction(params.id)) ?? null)
