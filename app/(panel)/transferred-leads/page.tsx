export const dynamic = 'force-dynamic'
import { TransferredLeadsPanel } from '@/components/transferred-leads-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listTelecallers } from '@/modules/leads/service'
import { listTransferred } from '@/modules/leads/rm'

// Transferred Leads: every random call and lead that went to the RM team, who has it now, its follow-ups and history.
// Counselors and telecallers see their branch's (a telecaller also the ones given to them); the RM team gives them out
// and answers "give it back" requests. ?state=all|pool|given|requests|mine &q=
export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string; q?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Transferred Leads')
  const sp = await searchParams
  const state = ['all', 'pool', 'given', 'requests', 'mine'].includes(sp.state ?? '') ? sp.state! : 'all'
  const isRm = ok('assign', 'lead')
  const d = await withTenant(actor, async (tx) => ({
    rows: await listTransferred(tx, actor, { state, q: sp.q }),
    people: isRm ? await listTelecallers(tx, actor) : [],
  }))
  return <TransferredLeadsPanel rows={d.rows} people={d.people.map((p) => ({ id: p.id, name: p.name, branch: p.branchCode, open: p.openLeads }))} state={state} q={sp.q ?? ''} isRm={isRm} me={actor.userId} showBranch={isSuper && !actor.branchId} />
}
