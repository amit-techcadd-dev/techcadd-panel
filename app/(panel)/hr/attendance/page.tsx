export const dynamic = 'force-dynamic'
import { HrAttendancePanel } from '@/components/hr-attendance'
import { AttendanceTabs, CorrectionsPanel, MonthlySummaryPanel } from '@/components/hr-corrections'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { attendanceReport, coreToday } from '@/modules/hr/attendance'
import { listCorrections, monthlySummary } from '@/modules/hr/corrections'

// Staff Attendance: one row per employee per day (absent days too) from the card readers, the kiosk and by hand;
// late, early and time deducted against each day's shift; edit times, mark present, HR rules and the sheet.
// Two more views: the attendance corrections employees ask for, and the monthly summary. Filters live in the address.
export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string; month?: string; from?: string; to?: string; branch?: string; emp?: string; q?: string }> }) {
  const { actor, isSuper, branches, ok } = await requirePage('Staff Attendance')
  const sp = await searchParams
  const view = sp.view === 'corrections' || sp.view === 'summary' ? sp.view : 'days'
  const branchId = sp.branch ?? (isSuper ? actor.branchId : null)
  const d = await withTenant(actor, async (tx) => {
    const corrections = await listCorrections(tx, actor, { branchId })
    return {
      corrections,
      report: view === 'days' ? await attendanceReport(tx, actor, { from: sp.from, to: sp.to, branchId, userId: sp.emp, q: sp.q }) : null,
      summary: view === 'summary' ? await monthlySummary(tx, actor, { month: sp.month, branchId }) : null,
      // employees under admin: present today or not, nothing more (not for head office, who sees them in full)
      core: view === 'days' && !isSuper ? await coreToday(tx, actor, branchId) : [],
    }
  })
  const waiting = d.corrections.filter((c) => c.status === 'pending' && c.userId !== actor.userId).length
  return (
    <>
      <AttendanceTabs view={view} waiting={waiting} branch={sp.branch ?? ''} />
      {d.report && (
        <HrAttendancePanel
          report={d.report} isSuper={isSuper} core={d.core}
          branches={isSuper ? branches.map((b) => ({ id: b.id, name: b.name })) : []}
          can={{
            times: isSuper || ok('times', 'staff') || ok('correct', 'staff'), present: ok('present', 'staff'), approve: ok('approve', 'staff'), tap: ok('update', 'staff'),
            plan: ok('plan', 'staff'), leave: ok('leave', 'staff'), export: ok('export', 'staff'), update: ok('update', 'staff'),
          }}
        />
      )}
      {view === 'corrections' && <CorrectionsPanel rows={d.corrections} canDecide={ok('correct', 'staff')} me={actor.userId} multiBranch={isSuper && !branchId} />}
      {d.summary && <MonthlySummaryPanel s={d.summary} canExport={ok('export', 'staff')} multiBranch={isSuper && !branchId} />}
    </>
  )
}
