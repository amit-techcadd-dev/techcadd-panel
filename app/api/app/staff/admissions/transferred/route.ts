import { withTenant } from '@/lib/db/withTenant'
import { listTelecallers } from '@/modules/leads/service'
import { listTransferred } from '@/modules/leads/rm'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { oneOf, param } from '../shared'

export const dynamic = 'force-dynamic'

// Staff app → Transferred Leads (app/(panel)/transferred-leads): calls and leads that went to the RM team, who has
// them now and any "give it back" request. ?state=all|pool|given|requests|mine · q= . The RM team (Lead
// Distribution's assign tick) also gets the people it can give them to.
export const GET = staffRoute('Transferred Leads', async ({ ctx, url }) => {
  const { actor, ok, isSuper } = ctx
  const state = oneOf(param(url, 'state'), ['all', 'pool', 'given', 'requests', 'mine'] as const) || 'all'
  const isRm = ok('assign', 'lead')
  const d = await withTenant(actor, async (tx) => ({
    rows: await listTransferred(tx, actor, { state, q: param(url, 'q') || undefined }),
    people: isRm ? await listTelecallers(tx, actor) : [],
  }))
  return plain({
    rows: d.rows, state, isRm, me: actor.userId, showBranch: isSuper && !actor.branchId,
    people: d.people.map((p) => ({ id: p.id, name: p.name, branch: p.branchCode, open: p.openLeads })),
  })
})
