import { sql } from 'drizzle-orm'
import { getConfig } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { WA_AUDIENCES, WA_FIELDS } from '@/lib/notify/whatsapp'
import { listBranches } from '@/modules/branches/service'
import { listBroadcasts, listCampaigns, MAX_RECIPIENTS } from '@/modules/notifications/broadcasts'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Bulk WhatsApp (as app/(panel)/whatsapp): the active campaigns head office listed (Settings → WhatsApp
// campaigns) with what fills each {{n}}, the course categories, courses and lead categories to pick who gets it, the
// branches (head office not working in one branch), whether WhatsApp is switched on, the most one send may go to, and
// the latest 30 sends with how many went out. The same reads as the panel page.
export const GET = staffRoute('Bulk WhatsApp', async ({ ctx: { actor, ok, isSuper, branches: mine } }) => {
  const wa = await getConfig('whatsapp')
  const d = await withTenant(actor, async (tx) => ({
    campaigns: await listCampaigns(tx, { activeOnly: true }),
    broadcasts: await listBroadcasts(tx, actor),
    departments: (await tx.execute<{ id: string; name: string }>(sql`select id, name from departments where is_active and status = 'approved' order by name`)).rows,
    courses: (await tx.execute<{ id: string; title: string; department_id: string }>(sql`select id, title, department_id from courses where is_active and status = 'approved' order by title`)).rows,
    categories: (await tx.execute<{ id: string; name: string }>(sql`select id, name from lead_categories where is_active order by sort_order, name`)).rows,
    branches: isSuper ? await listBranches(tx) : [],
  }))
  return plain({
    campaigns: d.campaigns, broadcasts: d.broadcasts, departments: d.departments, categories: d.categories,
    courses: d.courses.map((c) => ({ id: c.id, title: c.title, departmentId: c.department_id })),
    // head office sends to every branch or one; a branch (or head office working in one) to its own people only
    branches: isSuper && !actor.branchId ? d.branches.map((x) => ({ id: x.id, name: x.name })) : null,
    branchName: (isSuper ? d.branches : mine).find((x) => x.id === actor.branchId)?.name ?? null,
    isSuper,
    whatsappOn: !!wa.config.enabled && (wa.config.provider === 'meta' ? !!wa.secrets.token : !!wa.secrets.apiKey),
    max: MAX_RECIPIENTS,
    audiences: WA_AUDIENCES,
    fields: Object.fromEntries(Object.entries(WA_FIELDS).map(([k, v]) => [k, v.label])),
    can: { send: ok('create', 'broadcast') },
  })
})
