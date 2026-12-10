import { sql } from 'drizzle-orm'
import { withTenant } from '@/lib/db/withTenant'
import { defaultPct, listB2bLeads, listPartners } from '@/modules/b2b/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const STATES = ['waiting', 'placed', 'rejected', 'all']

// Staff app → B2B Partners (app/(panel)/b2b): the B2B inbox (partners' leads, ?state=waiting|placed|rejected|all,
// ?q= name, phone or partner), the partners with their figures (leads, students, fees, commission earned, paid out and
// due), the branches a lead can be sent to, the default commission % and what this person may do.
export const GET = staffRoute('B2B Partners', async ({ ctx: { actor, ok }, url }) => {
  const st = url.searchParams.get('state') ?? ''
  const state = STATES.includes(st) ? st : 'waiting'
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const d = await withTenant(actor, async (tx) => ({
    partners: await listPartners(tx, actor),
    leads: await listB2bLeads(tx, actor, { state, q: q || null }),
    branches: (await tx.execute<{ id: string; name: string }>(sql`select id, name from branch_options()`)).rows,
  }))
  return plain({ ...d, state, q, defaultPct: await defaultPct(), can: { create: ok('create', 'b2b'), update: ok('update', 'b2b'), assign: ok('assign', 'b2b'), payout: ok('payout', 'b2b') } })
})
