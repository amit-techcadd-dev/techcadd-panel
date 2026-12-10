import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { cachedCatalogs } from '@/modules/catalog/service'
import { CHANNEL, MIN_FIRST_PAYMENT, planLabel, planLimits } from '@/modules/fees/plan'
import { studentFees } from '@/modules/fees/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Record payment: what the panel's payment form (student fees page) works from: the balance, the
// installment due now, the plan, the course's dates (the next installment falls a month before it ends at the latest),
// the modes of payment and what each needs as proof, and whether this person may take a payment or back-date one.
export const GET = staffRoute<{ id: string }>('Collection', async ({ ctx: { actor, ok }, params: { id } }) => {
  const d = await withTenant(actor, async (tx) => ({ fees: await studentFees(tx, actor, id), catalogs: await cachedCatalogs(tx) }))
  if (!d.fees) throw new AppError(404, 'This registration was not found.', 'not_found')
  const r = d.fees.row
  const today = todayIST()
  const limits = planLimits(r.courseStart, r.courseEnd, today)
  return plain({
    today,
    row: { registrationId: r.registrationId, regNo: r.regNo, name: r.name, phone: r.phone, course: r.course, status: r.status, charged: r.charged, discounted: r.discounted, paid: r.paid, balance: r.balance, nextDue: r.nextDue, nextDueAmount: r.nextDueAmount, daysOverdue: r.daysOverdue },
    enrollmentDate: d.fees.enrollmentDate,
    plan: r.plan, planLabel: r.plan ? planLabel(r.plan) : null,
    // the first payment activates the student: at least this much (0 once something is paid)
    firstMin: r.paid <= 0 ? Math.min(MIN_FIRST_PAYMENT, r.balance) : 0,
    // without a plan, a payment that leaves a balance asks for the next installment, due by `nextBy` at the latest
    nextBy: limits && !limits.late ? limits.lastDue : null, courseEnd: limits?.end ?? null,
    paymentModes: d.catalogs.paymentModes,
    channels: CHANNEL,
    can: { collect: ok('create', 'fee'), backdate: ok('backdate', 'fee'), print: ok('print', 'receipt') },
  })
})
