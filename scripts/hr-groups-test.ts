// Team groups against the local dev DB in ONE rolled-back transaction: HR makes a group with a lead, people of another
// branch are refused, an employee cannot make groups, My HR shows one's teams with who is off today (names only), and
// the group filter's member list.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-groups-test.ts
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrEmployees, hrLeaves, hrLeaveTypes, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { todayIST } from '../lib/ist'
import { weekday } from '../modules/hr/days'
import { deleteGroup, groupMemberIds, listGroups, myTeams, saveGroup } from '../modules/hr/groups'

if (!/127\.0\.0\.1:5544|localhost:5544/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL is not the local dev database (127.0.0.1:5544)')
process.env.MESSAGES = 'off'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? '')
    check(name, !match || match.test(msg), match ? msg.slice(0, 140).replace(/\s+/g, ' ') : '')
  }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }

async function main() {
  const today = todayIST()
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HRGA', name: 'HR Test Groups A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HRGB', name: 'HR Test Groups B' }).returning()
      const mk = async (branchId: string, name: string, code: string) => {
        const [u] = await tx.insert(users).values({ branchId, name: `HR Test ${name}`, email: `hr-grp-test-${name.toLowerCase()}@test.invalid`, passwordHash: 'x' }).returning()
        await tx.insert(hrEmployees).values({ userId: u.id, branchId, empCode: `HRTG-${code}`, joiningDate: '2025-01-01' })
          .onConflictDoUpdate({ target: hrEmployees.userId, set: { empCode: `HRTG-${code}`, joiningDate: '2025-01-01' } })
        return u
      }
      const uH = await mk(a.id, 'Hr', 'H'), u1 = await mk(a.id, 'One', '1'), u2 = await mk(a.id, 'Two', '2'), u3 = await mk(a.id, 'Three', '3'), uB = await mk(b.id, 'Other', 'B')
      const hr: Actor = { userId: uH.id, role: 'hr', branchId: a.id }
      const one: Actor = { userId: u1.id, role: 'employee', branchId: a.id }

      await as(tx, hr)
      await throws(tx, 'someone of another branch cannot be in a group', () => saveGroup(tx, hr, { name: 'Sales', members: [u1.id, uB.id] }), /this branch/)
      const { id } = await saveGroup(tx, hr, { name: 'HR Test Sales', leadId: u2.id, members: [u1.id] })
      const gs = await listGroups(tx, hr)
      const g = gs.find((x) => x.id === id)!
      check('"All members" comes first with the whole branch', gs[0].builtIn && gs[0].members.length === 4)
      check('the lead is made a member', g.leadName === 'HR Test Two' && g.members.map((m) => m.userId).sort().join() === [u1.id, u2.id].sort().join())
      await throws(tx, 'two groups cannot share a name', () => saveGroup(tx, hr, { name: 'hr test sales', members: [] }), /already a group/)
      check('the group filter lists its members', (await groupMemberIds(tx, id))?.size === 2 && (await groupMemberIds(tx, 'all')) === null)

      // Two is on leave today (approved): One's team shows it
      await tx.execute(sql`reset role`)
      if (![0].includes(weekday(today))) {
        const [t] = await tx.select().from(hrLeaveTypes).where(sql`${hrLeaveTypes.branchId} IS NULL AND ${hrLeaveTypes.key} = 'casual'`)
        await tx.insert(hrLeaves).values({ userId: u2.id, branchId: a.id, fromDay: today, toDay: today, kind: 'paid', leaveTypeId: t.id, days: 1, reason: 'HR Test: private reason', status: 'approved' })
      }
      await as(tx, one)
      await throws(tx, 'an employee cannot make groups', () => saveGroup(tx, one, { name: 'Mine', members: [] }), /Forbidden/)
      const teams = await myTeams(tx, one)
      check('My HR: my group first, then All members', teams.length === 2 && teams[0].name === 'HR Test Sales' && teams[1].name === 'All members')
      if (![0].includes(weekday(today))) {
        check('…with who of them is off today (name only)', teams[0].offToday.join() === 'HR Test Two' && !JSON.stringify(teams).includes('private reason'))
        check('…and in All members too', teams[1].offToday.includes('HR Test Two'))
      }
      await as(tx, hr)
      await deleteGroup(tx, hr, id)
      check('a group can be deleted', !(await listGroups(tx, hr)).some((x) => x.id === id))
      void u3
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back)')
  process.exit(failed ? 1 : 0)
}
main()
