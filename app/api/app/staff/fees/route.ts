import { withTenant } from '@/lib/db/withTenant'
import { duesByMonth, listFeeChangeRequests, listFeesPage, mayFixFees } from '@/modules/fees/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const BALANCE = ['due', 'cleared', 'overdue', 'dead']
const SIZE = 25

// Staff app → Fees: each student's fees as the panel's Fees page lists them (same service and rules: the branch's own
// students, newest first). ?q= name, phone or registration ID; ?balance=due|cleared|overdue|dead; ?month=overdue|YYYY-MM
// (the "Due in" cards); ?page= (0 = first). With the Due-in cards (overdue, this month and the next five) and the fee
// changes admissions asked for, waiting for accounts.
export const GET = staffRoute('Fees', async ({ ctx: { actor, ok }, url }) => {
  const sp = url.searchParams
  const q = (sp.get('q') ?? '').trim().slice(0, 100)
  const balance = sp.get('balance') ?? ''
  const month = sp.get('month') ?? ''
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0))
  const f: Record<string, string> = {}
  if (BALANCE.includes(balance)) f.balance = balance
  if (month === 'overdue' || /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) f.month = month
  const d = await withTenant(actor, async (tx) => ({
    list: await listFeesPage(tx, actor, { query: { q, f, size: SIZE }, limit: SIZE, offset: page * SIZE, summary: true }),
    dues: page ? [] : await duesByMonth(tx, actor),
    requests: page ? [] : await listFeeChangeRequests(tx, actor),
  }))
  return plain({
    rows: d.list.rows, total: d.list.total, summary: d.list.summary ?? null, page, size: SIZE, dues: d.dues, requests: d.requests,
    can: { collect: ok('create', 'fee'), edit: ok('update', 'fee'), plan: ok('plan', 'fee'), discount: ok('discount', 'fee'), fix: mayFixFees(actor), decide: ok('update', 'fee') },
  })
})
