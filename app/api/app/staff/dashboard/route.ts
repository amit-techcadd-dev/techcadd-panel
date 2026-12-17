import { withSystem } from '@/lib/db/withTenant'
import { phoneAttendanceState } from '@/modules/hr/face'
import { loadDashboard } from '@/modules/home/load'
import { dashRange } from '@/modules/reports/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Dashboard: the panel's dashboard (app/(panel)/dashboard/page.tsx) as data, built by the same services
// with the same checks, so the app shows exactly the blocks the panel shows this person. ?from=&to= (YYYY-MM-DD) or
// ?period=all: the period of the numbers (none: this month so far). Money is in paise, as on the panel.
export const GET = staffRoute('Dashboard', async ({ ctx, url }) => {
  const { actor, ok, isSuper, session } = ctx
  const range = dashRange(url.searchParams.get('from'), url.searchParams.get('to'), url.searchParams.get('period') === 'all')
  // the admissions numbers: for whoever works leads or admissions, not for teaching staff (as the panel decides)
  const admissions = ok('read', 'report') && (ok('read', 'enquiry') || ok('read', 'call') || ok('read', 'lead') || ok('create', 'registration') || isSuper)
  const d = await loadDashboard(actor, { admissions, allBranches: ok('read', 'report') && isSuper && !actor.branchId, range })
  // "Mark today's attendance": anyone with an active HR profile; a super admin without one too (the first phone
  // check-in creates it). Card-only people are told to use their card, as on the panel.
  const showAtt = d.mine?.profile.isActive || actor.role === 'super_admin'
  const att = showAtt ? await withSystem((sys) => phoneAttendanceState(sys, actor.userId)).catch(() => null) : null
  const m = d.mine
  const markToday = showAtt ? {
    checkIn: m?.todayRec?.checkIn ?? null, checkOut: m?.todayRec?.checkOut ?? null, wfh: !!m?.todayRec?.wfh,
    free: m?.todayRec?.freeTime ? { ...m.todayRec.freeTime, out: m.todayRec.breakOut ?? null, back: m.todayRec.breakIn ?? null } : null,
    ...(att ?? { hasFace: false, cardOnly: false }),
    short: m ? { now: m.shortNow, today: m.shortToday, left: m.shortLeave.left, allowed: m.shortLeave.allowed } : null,
  } : null
  return plain({
    firstName: session.name.split(' ')[0],
    scopeLabel: actor.branchId || !isSuper ? d.branchName ?? 'Your branch' : 'All branches',
    canAddEnquiry: ok('create', 'enquiry'),
    // trainers and academic managers: the teaching sections are in `teaching` instead (as on the panel)
    home: d.teaching ? d.home.filter((x) => !x.teaching) : d.home,
    teaching: d.teaching, dash: d.dash, alerts: d.alerts, branches: d.branches, markToday,
    // "My summary" of the panel (the calendar and leave list stay on My HR)
    mine: m ? { month: m.month, today: m.today, balance: m.balance, totals: m.totals, lateRule: m.lateRule, shortLeave: m.shortLeave } : null,
  })
})
