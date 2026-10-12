export const dynamic = 'force-dynamic'
import { AnnouncementsPanel } from '@/components/announcements-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { canPostAnnouncements, listAnnouncements } from '@/modules/support/service'

// Announcements: the notice board on the student portal, with the ended ones too (for those who post).
export default async function Page() {
  const b = await requirePage('Announcements')
  const rows = await withTenant(b.actor, (tx) => listAnnouncements(tx, b.actor, true))
  return <AnnouncementsPanel rows={rows} canPost={canPostAnnouncements(b.actor)} isSuper={b.isSuper} actingBranchId={b.actor.branchId}
    branches={b.branches.map((x) => ({ id: x.id, code: x.code, name: x.name }))} />
}
