import { withTenant } from '@/lib/db/withTenant'
import { MIN_FIRST_PAYMENT } from '@/modules/fees/plan'
import { listRegistrations } from '@/modules/registrations/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const STATUSES = ['active', 'on_hold', 'discontinued', 'completed', 'transferred']
const SIZE = 25

// Staff app → Registrations: the registrations of the branch, newest first, as the panel's Registrations page lists
// them (same service, same rules: fees only with "See their fees"). ?q= name, phone or registration ID; ?status=; ?page= (0 = first).
export const GET = staffRoute('Registration', async ({ ctx: { actor, ok }, url }) => {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const status = url.searchParams.get('status') ?? ''
  const page = Math.max(0, Math.floor(Number(url.searchParams.get('page')) || 0))
  const list = await withTenant(actor, (tx) => listRegistrations(tx, actor, { query: { q, f: STATUSES.includes(status) ? { status } : {}, size: SIZE }, limit: SIZE, offset: page * SIZE }))
  return plain({
    total: list.total, summary: list.summary, page, size: SIZE,
    rows: list.rows.map((r) => ({
      id: r.id, regNo: r.regNo, name: r.name, phone: r.phone, course: r.course, department: r.department, mode: r.mode, status: r.status, kind: r.kind,
      enrollmentDate: String(r.enrollmentDate), totalFee: r.totalFee, statusNote: r.statusNote, feeRequest: r.feeRequest,
      // registered, but the first fee (at least the minimum) is not in yet: the panel shows "Inactive"
      inactive: r.status === 'active' && r.settled < MIN_FIRST_PAYMENT,
    })),
    can: {
      create: ok('create', 'registration'), seeFees: ok('money', 'registration'),
      // the student's fees page (Fees → See) and taking a payment there (Fees → Add)
      fees: ok('read', 'fee'), collect: ok('create', 'fee'),
    },
  })
})
