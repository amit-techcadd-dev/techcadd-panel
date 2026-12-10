import { saveLateRulesAction } from '@/app/hr-payroll-actions'
import { withTenant } from '@/lib/db/withTenant'
import { listEmployees } from '@/modules/hr/employees'
import { lateRulesOf, type LateRuleInput } from '@/modules/hr/payroll'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Late Rules (as app/(panel)/hr/late-rules, payroll:update): the branch's late rules - ranges of minutes
// late, whether they cut pay and how much, for everyone or the employees picked - and the branch's working employees
// to pick from. Rules are kept branch by branch: head office with no branch picked gets needBranch.
export const GET = staffRoute('Late Rules', async ({ ctx: { actor } }) => {
  const branchId = actor.branchId
  if (!branchId) return { needBranch: true, branchId: null, rules: [], people: [] }
  const d = await withTenant(actor, async (tx) => ({
    rules: await lateRulesOf(tx, branchId),
    people: (await listEmployees(tx, actor, { branchId })).filter((e) => e.isActive).map((e) => ({ userId: e.userId, name: e.name, empCode: e.empCode })),
  }))
  return plain({ needBranch: false, branchId, ...d })
})

// Staff app → Late Rules → save the branch's whole list at once, as the panel's "Save late rules" does: { rules:
// [{ fromMins, toMins (null = and more), deduct, cut, cutMinutes, userIds }] } (saveLateRulesAction: whole minutes,
// at most 40 rules, never two rules for the same people over the same minute). Adding, changing and removing one rule
// each send the list as it is after that change.
export const POST = staffRoute('Late Rules', async ({ req, ctx: { actor } }) => {
  const b = await body(req)
  if (!actor.branchId) throw new AppError(400, 'Pick a branch first')
  if (!Array.isArray(b.rules)) throw new AppError(400, 'Send the rules as a list', 'bad_request')
  return plain(unwrap(await saveLateRulesAction({ branchId: actor.branchId, rules: b.rules as LateRuleInput[] })) ?? [])
})
