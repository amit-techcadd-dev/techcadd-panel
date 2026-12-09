export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { myHome } from '@/modules/home/service'
import { hasTeachDash, teachingDash } from '@/modules/home/teaching-dash'
import { myHr } from '@/modules/hr/my'
import { phoneAttendanceState } from '@/modules/hr/face'
import { withSystem } from '@/lib/db/withTenant'
import { systemAlerts } from '@/modules/ops/status'
import { dashboard, dashRange } from '@/modules/reports/service'
import { branchBoard } from '@/modules/reports/branch-board'
import { sql } from 'drizzle-orm'

// ?from=YYYY-MM-DD&to=YYYY-MM-DD: the period of the numbers (none: this month so far)
const monthSoFar = () => { const t = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); return { from: t.slice(0, 8) + '01', to: t } }

export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; period?: string; tb?: string }> }) {
  const b = await requirePage('Dashboard')
  const sp = await searchParams
  const range = dashRange(sp.from, sp.to, sp.period === 'all')
  const { actor, ok } = b
  // the admissions numbers (enquiries, follow-ups with the leads' names, registrations): for whoever works leads or
  // admissions, not for teaching staff (trainers, academic managers), who have "See reports" for their own pages
  const admissions = ok('read', 'report') && (ok('read', 'enquiry') || ok('read', 'call') || ok('read', 'lead') || ok('create', 'registration') || b.isSuper)
  const d = await withTenant(actor, async (tx) => {
    const base = {
    home: await myHome(tx, actor),
    // trainers and academic managers (branch and online): the day's teaching work, in the order it happens
    teaching: hasTeachDash(actor) ? await teachingDash(tx, actor) : null,
    dash: admissions ? await dashboard(tx, actor, actor.branchId, range) : null,
    // head office, all branches: the branch list for "Enquiries vs registrations", and that branch's own numbers (?tb=)
    trend: ok('read', 'report') && b.isSuper && !actor.branchId ? await (async () => {
      const list = (await tx.execute<{ id: string; name: string }>(sql`select id, name from branches where is_active order by name`)).rows
      const branchId = sp.tb && list.some((x) => x.id === sp.tb) ? sp.tb : null
      return { branchId, list, data: branchId ? await dashboard(tx, actor, branchId, range) : null }
    })() : null,
    alerts: await systemAlerts(tx, actor),
    // the person's own leaves, late days and absent days (only with an HR profile)
    mine: await myHr(tx, actor).then((v) => v && JSON.parse(JSON.stringify(v))).catch(() => null),
    }
    // head office, all branches: a card per branch and the bars comparing them, over the dashboard's own period (All
    // time: from the first day the dashboard worked out, not today)
    const branches = ok('read', 'report') && b.isSuper && !actor.branchId
      ? await branchBoard(tx, actor, base.dash ? { from: base.dash.range.from, to: base.dash.range.to } : range ?? monthSoFar()) : null
    return { ...base, branches }
  })
  // anyone with an active HR profile: "Mark today's attendance" from their own panel (the face saved once at the tablet)
  // super admin without an HR profile yet: show the card anyway (phoneTap auto-creates the profile on first check-in)
  const showAtt = d.mine?.profile.isActive || actor.role === 'super_admin'
  const att = showAtt ? await withSystem((sys) => phoneAttendanceState(sys, actor.userId)).catch(() => null) : null
  const markToday = showAtt ? { checkIn: d.mine?.todayRec?.checkIn ?? null, checkOut: d.mine?.todayRec?.checkOut ?? null, wfh: !!d.mine?.todayRec?.wfh, free: d.mine?.todayRec?.freeTime ? { ...d.mine.todayRec.freeTime, out: d.mine.todayRec.breakOut ?? null, back: d.mine.todayRec.breakIn ?? null } : null, ...att ?? { hasFace: false, cardOnly: false }, short: d.mine ? { now: d.mine.shortNow, today: d.mine.shortToday, left: d.mine.shortLeave.left, allowed: d.mine.shortLeave.allowed } : null } : null
  return <Screen name="dashboard"
    home={{ sections: d.teaching ? d.home.filter((x) => !x.teaching) : d.home, roleLabel: b.user.roleLabel }}
    dashboard={{ data: d.dash, firstName: b.user.name.split(' ')[0], scopeLabel: actor.branchId || !b.isSuper ? b.user.branchName : 'All branches', canAddEnquiry: ok('create', 'enquiry'), alerts: d.alerts, mine: d.mine, branches: d.branches, trend: d.trend, markToday, teaching: d.teaching }} />
}
