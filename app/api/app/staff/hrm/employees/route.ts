import { withTenant } from '@/lib/db/withTenant'
import { listReaders, listUnknownCards } from '@/modules/hr/employees'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Cards & Readers (as app/(panel)/hr/employees), read only: cards tapped that belong to nobody yet, and the
// card readers (with "Card readers": staff:assign). Giving a card to someone is done in Users & Staff in the panel.
export const GET = staffRoute('Employees', async ({ ctx: { actor, ok } }) => {
  const readers = ok('assign', 'staff')
  const d = await withTenant(actor, async (tx) => ({
    cards: await listUnknownCards(tx, actor).catch(() => []),
    readers: readers ? await listReaders(tx, actor) : [],
  }))
  return plain({ ...d, canReaders: readers })
})
