import { withTenant } from '@/lib/db/withTenant'
import { studentFees } from '@/modules/fees/service'
import { registrationDetails } from '@/modules/registrations/service'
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
    },
    can: {
      fees: ok('read', 'fee'), collect: ok('create', 'fee'), receipts: ok('read', 'receipt'), print: ok('print', 'receipt'),
      create: ok('create', 'registration'),
    },
  })
})
