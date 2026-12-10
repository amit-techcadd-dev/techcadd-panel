import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { planLabel, planLimits } from '@/modules/fees/plan'
import { studentFees } from '@/modules/fees/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → one student's fees, as the panel's /fees/<id> page (studentFees: Fees → See; receipts with Receipts → See):
// the plan and its installments, payments, the ledger, fee changes asked, accounts' remarks, and what the course allows
// a plan (installments stop a month before it ends).
export const GET = staffRoute<{ id: string }>(null, async ({ ctx: { actor, ok, modules }, params }) => {
  if (!modules.includes('Fees') && !modules.includes('Registration') && !modules.includes('Students')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  if (!ok('read', 'fee')) throw new AppError(403, 'A student’s fees need Fees → See.', 'forbidden')
  const f = await withTenant(actor, (tx) => studentFees(tx, actor, params.id))
  if (!f) throw new AppError(404, 'This registration was not found.', 'not_found')
  const today = todayIST()
  return plain({
    ...f, today, planLabel: f.row.plan ? planLabel(f.row.plan) : null, limits: planLimits(f.row.courseStart, f.row.courseEnd, today),
    can: {
      collect: ok('create', 'fee'), edit: ok('update', 'fee'), plan: ok('plan', 'fee'), request: ok('request', 'fee'),
      receipts: ok('read', 'receipt'), print: ok('print', 'receipt'),
    },
  })
})
