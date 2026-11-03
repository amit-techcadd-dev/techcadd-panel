export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { listCollegeLeads } from '@/modules/college-leads/service'

// College Leads: quiz and seminar sign-ups, open-link sign-ups and leads added by hand, by college and site. As on Web
// Leads: head office sees every one, a branch its own (RLS), and each is also on Leads.
export default async function Page() {
  const { actor, ok, branches } = await requirePage('College Leads')
  const d = await withTenant(actor, async (tx) => ({ ...(await listCollegeLeads(tx, actor, { limit: 50 })), catalogs: await cachedCatalogs(tx) }))
  return <Screen name="collegeLeads" props={{
    rows: d.rows, total: d.total, sites: d.sites, branches: branches.filter((b) => b.status === 'active').map((b) => ({ id: b.id, code: b.code, name: b.name })),
    canAdd: ok('create', 'collegelead'), canAssign: ok('assign', 'collegelead'), canEdit: ok('update', 'collegelead'), canDelete: ok('delete', 'collegelead'), canOpenLead: ok('read', 'enquiry'), canEditLead: ok('update', 'enquiry'), catalogs: d.catalogs,
  }} />
}
