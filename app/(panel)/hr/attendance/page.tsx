export const dynamic = 'force-dynamic'
import { HrAttendancePanel } from '@/components/hr-attendance'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { attendanceReport } from '@/modules/hr/attendance'

// Staff Attendance: one row per employee per day (absent days too) from the card readers, the kiosk and by hand;
// late, early and time deducted against each day's shift; edit times, mark present, HR rules and the sheet.
// The period and filters live in the address, as on Expenses.
export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; branch?: string; emp?: string; q?: string }> }) {
  const { actor, isSuper, branches, ok } = await requirePage('Staff Attendance')
  const sp = await searchParams
  const report = await withTenant(actor, (tx) => attendanceReport(tx, actor, { from: sp.from, to: sp.to, branchId: sp.branch ?? (isSuper ? actor.branchId : null), userId: sp.emp, q: sp.q }))
  return (
    <HrAttendancePanel
      report={report} isSuper={isSuper}
      branches={isSuper ? branches.map((b) => ({ id: b.id, name: b.name })) : []}
      can={{
        times: ok('times', 'staff'), present: ok('present', 'staff'), approve: ok('approve', 'staff'), tap: ok('update', 'staff'),
        plan: ok('plan', 'staff'), leave: ok('leave', 'staff'), export: ok('export', 'staff'),
      }}
    />
  )
}
