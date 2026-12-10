import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { listBranches } from '@/modules/branches/service'
import { cachedCatalogs } from '@/modules/catalog/service'
import { collectionReport } from '@/modules/fees/collection'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const SIZE = 25

// Staff app → Collections: the money received in a period (today by default), by mode, with the payments listed, as
// the panel's Collection page shows it (same report, same rules). ?from=&to= (YYYY-MM-DD, India), ?mode= (a payment
// mode id), ?branch= (head office: a branch id, or "all"; branch staff always see their own), ?page= (0 = first).
export const GET = staffRoute('Collection', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const sp = url.searchParams
  const t = todayIST()
  const qf = sp.get('from') ?? '', qt = sp.get('to') ?? ''
  // the period as the panel page reads it
  const from = ISO.test(qf) ? qf : t
  const to = ISO.test(qt) && qt >= from ? qt : from > t ? from : ISO.test(qt) ? from : t
  const branch = sp.get('branch') ?? ''
  const branchId = isSuper ? (branch === 'all' ? null : branch || actor.branchId || null) : null
  const modeId = sp.get('mode') || null
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0))
  const d = await withTenant(actor, async (tx) => ({ report: await collectionReport(tx, actor, { from, to, branchId, modeId, page, size: SIZE }), catalogs: await cachedCatalogs(tx), branches: isSuper ? await listBranches(tx) : [] }))
  const r = d.report
  return plain({
    today: t, from: r.from, to: r.to, branchId: branchId ?? '', modeId: modeId ?? '',
    total: r.total, count: r.count, students: r.students, by: r.by, series: r.series, byMode: r.byMode, byCourse: r.byCourse, byBranch: r.byBranch,
    unfiltered: r.unfiltered, expenses: r.expenses, rows: r.rows, page: r.page, size: r.size,
    paymentModes: d.catalogs.paymentModes,
    // head office picks any branch (as on the panel page); branch staff always see their own
    branches: d.branches.map((b) => ({ id: b.id, name: b.name })),
    can: { receipts: ok('read', 'receipt'), print: ok('print', 'receipt'), collect: ok('create', 'fee') },
  })
})
