import { withTenant } from '@/lib/db/withTenant'
import { studentFees } from '@/modules/fees/service'
import { REG_TRANSITIONS, registrationDetails } from '@/modules/registrations/service'
import type { RegistrationStatus } from '@/modules/registrations/status'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → one registration: everything the panel's View window shows (personal details only with "See personal
// details", fees only with "See their fees"), and, for whoever may open the student's fees page (Fees → See), its
// installments and receipts (receipts with Receipts → See).
export const GET = staffRoute<{ id: string }>('Registration', async ({ ctx: { actor, ok }, params: { id } }) => {
  const d = await withTenant(actor, async (tx) => {
    const reg = await registrationDetails(tx, actor, id)
    if (!reg) return null
    return { reg, fees: ok('read', 'fee') ? await studentFees(tx, actor, id) : null }
  })
  if (!d) throw new AppError(404, 'This registration was not found.', 'not_found')
  const f = d.fees
  return plain({
    reg: d.reg,
    fees: f && {
      charged: f.row.charged, discounted: f.row.discounted, paid: f.row.paid, balance: f.row.balance, totalFee: f.totalFee,
      nextDue: f.row.nextDue, nextDueAmount: f.row.nextDueAmount, daysOverdue: f.row.daysOverdue, plan: f.row.plan,
      installments: f.installments,
      receipts: f.receipts.map((r) => ({ receiptNo: r.receiptNo, amount: r.amount, paidAt: r.paidAt, mode: r.mode, txnRef: r.txnRef, paperSlip: r.paperSlip, receivedBy: r.receivedBy, cancelled: !!r.reversal, reversal: r.reversal })),
      oldPayments: f.oldPayments,
      // fee changes asked of accounts (newest first); one open at a time
      requests: f.requests.map((q) => ({ id: q.id, status: q.status, currentTotal: q.currentTotal, newTotal: q.newTotal, reason: q.reason, requestedBy: q.requestedBy, requestedAt: q.requestedAt, decisionNote: q.decisionNote })),
    },
    // the statuses it can move to (REG_TRANSITIONS), when this person may change it
    next: ok('status', 'registration') && (d.reg.status !== 'completed' || ok('approve', 'registration')) ? REG_TRANSITIONS[d.reg.status as RegistrationStatus] ?? [] : [],
    can: {
      fees: ok('read', 'fee'), collect: ok('create', 'fee'), receipts: ok('read', 'receipt'), print: ok('print', 'receipt'),
      create: ok('create', 'registration'),
      status: ok('status', 'registration'), reactivate: ok('approve', 'registration'), update: ok('update', 'registration'),
      details: ok('details', 'registration'), course: ok('course', 'registration'),
      // fee change: admissions asks accounts (Fees → Request change); accounts changes it (Fees → Edit) or the plan (Fees → Plan)
      requestFee: ok('request', 'fee'), changeFee: ok('update', 'fee'), plan: ok('plan', 'fee'),
      docs: ok('read', 'document'), upload: ok('create', 'document'),
      transfer: ok('create', 'transfer'), share: ok('create', 'share'),
    },
  })
})
