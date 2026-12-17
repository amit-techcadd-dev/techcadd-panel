import { sql } from 'drizzle-orm'
import { withTenant, type Actor } from '@/lib/db/withTenant'
import { myHr } from '@/modules/hr/my'
import { systemAlerts } from '@/modules/ops/status'
import { branchBoard } from '@/modules/reports/branch-board'
import { dashboard, type DashRange } from '@/modules/reports/service'
import { myHome } from './service'
import { absentStudents, hasTeachDash, teachingDash } from './teaching-dash'

// this month so far (India time): the branch board's period when the admissions numbers are not shown
const monthSoFar = () => { const t = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); return { from: t.slice(0, 8) + '01', to: t } }

/**
 * What the Dashboard shows this person, for the panel's page and the staff app: four independent parts read side by
 * side, not one after the other, so it takes as long as the longest, not the sum.
 * admissions: the admissions numbers are theirs to see; allBranches: head office with no branch picked; trendBranch:
 * the branch picked in "Enquiries vs registrations" (the panel only; undefined = not wanted).
 */
export async function loadDashboard(actor: Actor, show: { admissions: boolean; allBranches: boolean; range: DashRange | null; trendBranch?: string | null }) {
  const { admissions, allBranches, range, trendBranch } = show
  const [own, teaching, absent, numbers] = await Promise.all([
    withTenant(actor, async (tx) => ({
      home: await myHome(tx, actor),
      alerts: await systemAlerts(tx, actor),
      branchName: actor.branchId ? (await tx.execute<{ name: string }>(sql`select name from branches where id = ${actor.branchId}`)).rows[0]?.name ?? 'Branch' : null,
      // the person's own leaves, late days and absent days (only with an HR profile); last, a failure here never hides the rest
      mine: await myHr(tx, actor).catch(() => null),
    })),
    // trainers and academic managers (branch and online): the day's teaching work, in the order it happens
    hasTeachDash(actor) ? withTenant(actor, (tx) => teachingDash(tx, actor, { withAbsent: false })) : null,
    hasTeachDash(actor) ? withTenant(actor, (tx) => absentStudents(tx, actor)) : [],
    admissions || allBranches ? withTenant(actor, async (tx) => {
      const dash = admissions ? await dashboard(tx, actor, actor.branchId, range) : null
      // head office, all branches: the branch list for "Enquiries vs registrations", and that branch's own numbers
      const trend = allBranches && trendBranch !== undefined ? await (async () => {
        const list = (await tx.execute<{ id: string; name: string }>(sql`select id, name from branches where is_active order by name`)).rows
        const branchId = trendBranch && list.some((x) => x.id === trendBranch) ? trendBranch : null
        return { branchId, list, data: branchId ? await dashboard(tx, actor, branchId, range) : null }
      })() : null
      // and a card per branch with the bars comparing them, over the dashboard's own period (All time: from the first day
      // the dashboard worked out, not today)
      const branches = allBranches ? await branchBoard(tx, actor, dash ? { from: dash.range.from, to: dash.range.to } : range ?? monthSoFar()) : null
      return { dash, trend, branches }
    }) : { dash: null, trend: null, branches: null },
  ])
  return { ...own, teaching: teaching && { ...teaching, absent }, ...numbers }
}
