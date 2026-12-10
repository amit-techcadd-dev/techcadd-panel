import { withTenant } from '@/lib/db/withTenant'
import { certificatePage, getEligibility } from '@/modules/certificates/service'
import { listDocuments } from '@/modules/documents/service'
import { studentFees } from '@/modules/fees/service'
import { registrationDetails } from '@/modules/registrations/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a student's profile, as the panel's Students page opens it: contact, course and batch (the Students row:
// certificatePage, found by ?regNo=), fees (Fees → See), the certificate and what still blocks it, and documents
// (Documents → See). Each part only with its own tick, by the panel's own services.
export const GET = staffRoute<{ id: string }>('Students', async ({ ctx: { actor, ok }, params, url }) => {
  const d = await withTenant(actor, async (tx) => {
    const reg = ok('read', 'registration') ? await registrationDetails(tx, actor, params.id) : null
    const regNo = reg?.regNo ?? (url.searchParams.get('regNo') ?? '').trim().slice(0, 40)
    const row = regNo ? (await certificatePage(tx, actor, { query: { q: regNo }, limit: 10 })).rows.find((r) => r.registrationId === params.id) ?? null : null
    if (!reg && !row) return null
    return {
      reg, row,
      eligibility: await getEligibility(tx, params.id).catch(() => null),
      fees: ok('read', 'fee') ? await studentFees(tx, actor, params.id).catch(() => null) : null,
      documents: ok('read', 'document') ? await listDocuments(tx, actor, params.id) : null,
    }
  })
  if (!d) throw new AppError(404, 'This student was not found.', 'not_found')
  const f = d.fees
  return plain({
    reg: d.reg, row: d.row, eligibility: d.eligibility, documents: d.documents,
    fees: f && { charged: f.row.charged, discounted: f.row.discounted, paid: f.row.paid, balance: f.row.balance, nextDue: f.row.nextDue, nextDueAmount: f.row.nextDueAmount, daysOverdue: f.row.daysOverdue, plan: f.row.plan, installments: f.installments },
    can: { fees: ok('read', 'fee'), collect: ok('create', 'fee'), registration: ok('read', 'registration'), docs: ok('read', 'document'), upload: ok('create', 'document') },
  })
})
