export const dynamic = 'force-dynamic'
import { sql } from 'drizzle-orm'
import { B2bPanel } from '@/components/b2b-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { defaultPct, listB2bLeads, listPartners } from '@/modules/b2b/service'

// B2B Partners: the B2B inbox (partners' leads waiting for a branch), the partners, and each partner's students,
// earnings and payouts. ?tab=inbox|partners & ?state=waiting|placed|rejected|all
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; state?: string; q?: string }> }) {
  const { actor, ok } = await requirePage('B2B Partners')
  const sp = await searchParams
  const state = ['waiting', 'placed', 'rejected', 'all'].includes(sp.state ?? '') ? sp.state! : 'waiting'
  const d = await withTenant(actor, async (tx) => ({
    partners: await listPartners(tx, actor),
    leads: await listB2bLeads(tx, actor, { state, q: sp.q ?? null }),
    branches: (await tx.execute<{ id: string; name: string }>(sql`select id, name from branch_options()`)).rows,
  }))
  return (
    <B2bPanel tab={sp.tab === 'partners' ? 'partners' : 'inbox'} state={state} q={sp.q ?? ''} {...d} defaultPct={await defaultPct()}
      can={{ create: ok('create', 'b2b'), update: ok('update', 'b2b'), assign: ok('assign', 'b2b'), payout: ok('payout', 'b2b') }} />
  )
}
