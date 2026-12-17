export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { phoneAttendanceState } from '@/modules/hr/face'
import { withSystem } from '@/lib/db/withTenant'
import { loadDashboard } from '@/modules/home/load'
import { dashRange } from '@/modules/reports/service'

// ?from=YYYY-MM-DD&to=YYYY-MM-DD: the period of the numbers (none: this month so far)
export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; period?: string; tb?: string }> }) {
  const b = await requirePage('Dashboard')
  const sp = await searchParams
  const range = dashRange(sp.from, sp.to, sp.period === 'all')
  const { actor, ok } = b
  // the admissions numbers (enquiries, follow-ups with the leads' names, registrations): for whoever works leads or
  // admissions, not for teaching staff (trainers, academic managers), who have "See reports" for their own pages
  const admissions = ok('read', 'report') && (ok('read', 'enquiry') || ok('read', 'call') || ok('read', 'lead') || ok('create', 'registration') || b.isSuper)
  const { mine, ...rest } = await loadDashboard(actor, { admissions, allBranches: ok('read', 'report') && b.isSuper && !actor.branchId, range, trendBranch: sp.tb ?? null })
  const d = { ...rest, mine: mine && (JSON.parse(JSON.stringify(mine)) as typeof mine) }
  // anyone with an active HR profile: "Mark today's attendance" from their own panel (the face saved once at the tablet)
  // super admin without an HR profile yet: show the card anyway (phoneTap auto-creates the profile on first check-in)
  const showAtt = d.mine?.profile.isActive || actor.role === 'super_admin'
  const att = showAtt ? await withSystem((sys) => phoneAttendanceState(sys, actor.userId)).catch(() => null) : null
  const markToday = showAtt ? { checkIn: d.mine?.todayRec?.checkIn ?? null, checkOut: d.mine?.todayRec?.checkOut ?? null, wfh: !!d.mine?.todayRec?.wfh, free: d.mine?.todayRec?.freeTime ? { ...d.mine.todayRec.freeTime, out: d.mine.todayRec.breakOut ?? null, back: d.mine.todayRec.breakIn ?? null } : null, ...att ?? { hasFace: false, cardOnly: false }, short: d.mine ? { now: d.mine.shortNow, today: d.mine.shortToday, left: d.mine.shortLeave.left, allowed: d.mine.shortLeave.allowed } : null } : null
  return <Screen name="dashboard"
    home={{ sections: d.teaching ? d.home.filter((x) => !x.teaching) : d.home, roleLabel: b.user.roleLabel }}
    dashboard={{ data: d.dash, firstName: b.user.name.split(' ')[0], scopeLabel: actor.branchId || !b.isSuper ? b.user.branchName : 'All branches', canAddEnquiry: ok('create', 'enquiry'), alerts: d.alerts, mine: d.mine, branches: d.branches, trend: d.trend, markToday, teaching: d.teaching }} />
}
