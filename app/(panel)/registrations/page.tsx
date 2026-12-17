export const dynamic = 'force-dynamic'
import { RegLinksPanel } from '@/components/reg-links-panel'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { listRegistrations } from '@/modules/registrations/service'
import { listRegLinks } from '@/modules/registrations/links'
import { mayRequestTransfer, transferTargets } from '@/modules/registrations/transfer'
import { mayAskShare } from '@/modules/registrations/shares'
import { summaryOf } from '@/modules/reports/service'

export default async function Page() {
  const { actor, ok, needsBranch, isSuper } = await requirePage('Registration')
  const d = await withTenant(actor, async (tx) => ({ list: await listRegistrations(tx, actor, { limit: 25 }), catalogs: await cachedCatalogs(tx), sums: await summaryOf(tx, actor, 'registrations'), links: await listRegLinks(tx, actor) }))
  return <>
    {(ok('read', 'reglink') || ok('create', 'reglink')) && <RegLinksPanel rows={d.links} canMake={ok('create', 'reglink')} canRegister={ok('create', 'registration')} needsBranch={needsBranch} branches={d.catalogs.branches} />}
    <Screen name="registrations" props={{
    mode: 'list', rows: d.list.rows.map((r) => ({ ...r, enrollmentDate: String(r.enrollmentDate) })), total: d.list.total, summary: d.sums, catalogs: d.catalogs,
    canCreate: ok('create', 'registration'), canUpdate: ok('update', 'registration'), canReactivate: ok('approve', 'registration'), canDelete: ok('delete', 'registration'), canSeeFees: ok('money', 'registration'), canStatus: ok('status', 'registration'), canBackdate: ok('backdate', 'registration'), canDetails: ok('details', 'registration'), canComplete: ok('complete', 'registration'),
    docs: { read: ok('read', 'document'), idproof: ok('idproof', 'document'), upload: ok('create', 'document'), delete: ok('delete', 'document') }, needsBranch,
    // a branch moves / shares its own students; head office can do it for any branch, also while working in all branches
    transferBranches: mayRequestTransfer(actor) && (actor.branchId || isSuper) ? await transferTargets(actor) : [],
    shareBranches: mayAskShare(actor) && (actor.branchId || isSuper) && !actor.ownOnly ? await transferTargets(actor) : [],
  }} />
  </>
}
