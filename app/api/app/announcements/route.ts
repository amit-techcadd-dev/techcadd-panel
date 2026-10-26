import { withTenant } from '@/lib/db/withTenant'
import { appRoute } from '@/modules/portal/app-api'
import { listAnnouncements } from '@/modules/support/service'

export const dynamic = 'force-dynamic'

// The notices for this student's branch (and head office's), pinned first.
export const GET = appRoute(async ({ ctx: { actor } }) => withTenant(actor, (tx) => listAnnouncements(tx, actor)))
