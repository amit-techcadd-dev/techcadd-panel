import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/modules/fees/plan'
import { lettersFromRegistrations, listInternships } from '@/modules/letters/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Internship Requests (?page=requests) and Internship Complete (?page=complete): the panel's internship
// letters, same services and rules (branches scoped by RLS). ?tab= (the panel's tabs, "from" = from registrations), ?q=
export const GET = staffRoute(null, async ({ ctx: { actor, ok, isSuper, modules }, url }) => {
  const sp = url.searchParams
  const page = sp.get('page') === 'complete' ? 'complete' : 'requests'
  if (!modules.includes(page === 'complete' ? 'Internship Complete' : 'Internship Requests')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const q = (sp.get('q') ?? '').trim().slice(0, 80)
  const d = await withTenant(actor, async (tx) => {
    const all = await lettersFromRegistrations(tx, actor, { q, branchId: null })
    const fromReg = page === 'complete' ? all.filter((r) => r.completion) : all
    const tab = sp.get('tab') || (fromReg.length ? 'from' : page === 'complete' ? 'requested' : 'offer')
    return { tab, fromReg, data: await listInternships(tx, actor, { tab: tab === 'from' ? 'all' : tab, q, today: todayIST(), branchId: null }) }
  })
  return plain({
    page, tab: d.tab, counts: d.data.counts, showBranch: isSuper,
    rows: d.tab === 'from' ? [] : d.data.rows.map(({ input, ...r }) => ({ ...r, domain: input.domain ?? null, skills: input.skills ?? null, project: input.project ?? null })),
    fromReg: d.fromReg.map(({ prefill: _p, ...r }) => r),
    can: { request: ok('create', 'internship'), issue: ok('approve', 'internship'), cancel: ok('cancel', 'internship') },
  })
})
