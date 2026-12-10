import { withTenant } from '@/lib/db/withTenant'
import { listFees } from '@/modules/fees/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Record payment → find the student: the branch's registrations with their fees, as the panel's Fees list
// searches them (name, phone or registration ID; newest first). ?q=
export const GET = staffRoute('Collection', async ({ ctx: { actor }, url }) => {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const rows = await withTenant(actor, (tx) => listFees(tx, actor, { query: { q }, limit: 20 }))
  return plain(rows.map((r) => ({
    registrationId: r.registrationId, regNo: r.regNo, name: r.name, phone: r.phone, course: r.course, status: r.status,
    balance: r.balance, paid: r.paid, nextDue: r.nextDue, nextDueAmount: r.nextDueAmount, daysOverdue: r.daysOverdue,
  })))
})
