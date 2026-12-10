import { sql } from 'drizzle-orm'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { myHome } from '@/modules/home/service'
import { hasTeachDash, teachingDash } from '@/modules/home/teaching-dash'
import { myHr } from '@/modules/hr/my'
import { phoneAttendanceState } from '@/modules/hr/face'
import { systemAlerts } from '@/modules/ops/status'
import { dashboard, dashRange } from '@/modules/reports/service'
import { branchBoard } from '@/modules/reports/branch-board'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// this month so far (India time): the branch board's period when the admissions numbers are not shown
const monthSoFar = () => { const t = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); return { from: t.slice(0, 8) + '01', to: t } }

// Staff app → Dashboard: the panel's dashboard (app/(panel)/dashboard/page.tsx) as data, built by the same services
// with the same checks, so the app shows exactly the blocks the panel shows this person. ?from=&to= (YYYY-MM-DD) or
// ?period=all: the period of the numbers (none: this month so far). Money is in paise, as on the panel.
export const GET = staffRoute('Dashboard', async ({ ctx, url }) => {
  const { actor, ok, isSuper, session } = ctx
  const range = dashRange(url.searchParams.get('from'), url.searchParams.get('to'), url.searchParams.get('period') === 'all')
  // the admissions numbers: for whoever works leads or admissions, not for teaching staff (as the panel decides)
  const admissions = ok('read', 'report') && (ok('read', 'enquiry') || ok('read', 'call') || ok('read', 'lead') || ok('create', 'registration') || isSuper)
  const d = await withTenant(actor, async (tx) => {
    const home = await myHome(tx, actor)
    const teaching = hasTeachDash(actor) ? await teachingDash(tx, actor) : null
    const dash = admissions ? await dashboard(tx, actor, actor.branchId, range) : null
    const alerts = await systemAlerts(tx, actor)
    // the name of the branch the numbers are for (the panel's header chip)
    const branchName = actor.branchId ? (await tx.execute<{ name: string }>(sql`select name from branches where id = ${actor.branchId}`)).rows[0]?.name ?? 'Branch' : null
    // the person's own leaves, late days and absent days (only with an HR profile); a failure here never hides the rest
    const mine = await myHr(tx, actor).catch(() => null)
    // head office, all branches: a card per branch over the dashboard's own period
    const branches = ok('read', 'report') && isSuper && !actor.branchId
      ? await branchBoard(tx, actor, dash ? { from: dash.range.from, to: dash.range.to } : range ?? monthSoFar()) : null
    return { home, teaching, dash, alerts, mine, branches, branchName }
  })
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
