export const dynamic = 'force-dynamic'
import { HelpDesk } from '@/components/help-desk'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listTickets, TICKET_CATEGORIES } from '@/modules/support/service'

// Help Desk: the tickets the branch's students raised from their portal (every branch for head office).
export default async function Page() {
  const { actor, isSuper } = await requirePage('Help Desk')
  const rows = await withTenant(actor, (tx) => listTickets(tx, actor))
  return <HelpDesk rows={rows} categories={Object.fromEntries(TICKET_CATEGORIES.map((c) => [c.key, c.label]))} showBranch={isSuper && !actor.branchId} />
}
