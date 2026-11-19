// "Which leads a role sees" (roles.lead_sources, policy lead_sources): against the real DB, in ONE transaction rolled back.
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, lookups, roles, userRoles, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createEnquiry, listEnquiries } from '../modules/enquiries/service'
import { setRoleLeadSources } from '../modules/roles/service'
import { distributeLeads, leadPool, poolList, takeLead } from '../modules/leads/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') } catch (e) { await tx.execute(sql`rollback to savepoint sp`); check(name, match.test(String(e)), String(e).slice(0, 90)) }
}

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'LS1', name: 'Lead Sources Test' }).returning()
      const [sup] = await tx.insert(users).values({ name: 'LS Sup', email: 'lss@test.invalid', passwordHash: 'x' }).returning()
      const [cou] = await tx.insert(users).values({ branchId: a.id, name: 'LS Counselor', email: 'lsc@test.invalid', passwordHash: 'x' }).returning()
      const [other] = await tx.insert(users).values({ branchId: a.id, name: 'LS Other', email: 'lso@test.invalid', passwordHash: 'x' }).returning()
      const perms = ['catalog:read', 'enquiry:read', 'enquiry:create', 'lead:read']
      await tx.insert(roles).values({ key: 'ls_test_role', name: 'LS Test Role', kind: 'staff', permissions: perms })
      await tx.insert(userRoles).values([{ userId: sup.id, role: 'super_admin' }, { userId: cou.id, role: 'ls_test_role' }, { userId: other.id, role: 'counselor' }])
      const src = await tx.select().from(lookups).where(eq(lookups.kind, 'enquiry_source')).limit(2)
      if (src.length < 2) throw new Error('needs two lead sources')
      const [walk, web] = src
      const [dept] = await tx.select().from(departments).limit(1)
      const S: Actor = { userId: sup.id, role: 'super_admin', branchId: a.id }
      const C: Actor = { userId: cou.id, role: 'ls_test_role' as never, roles: ['ls_test_role'], perms, branchId: a.id }
      const O: Actor = { userId: other.id, role: 'counselor', branchId: a.id }

      // three leads by someone else: one walk-in, one website, one website given to the counselor
      await applyTenant(tx, O)
      const mk = async (n: string, phone: string, sourceId: string) => (await createEnquiry(tx, O, { person: { firstName: n, phone }, departmentId: dept.id, sourceId, proposedFee: 100000, lead: { visited: false, callDone: false } })).enquiry.id
      const eWalk = await mk('Walk', '9000000701', walk.id), eWeb = await mk('Web', '9000000702', web.id), eGiven = await mk('Given', '9000000703', web.id)
      await tx.execute(sql`update enquiries set assigned_to = ${cou.id} where id = ${eGiven}`)

      const seen = async (who: Actor) => { await applyTenant(tx, who); return new Set((await listEnquiries(tx, who, { limit: 100 })).rows.map((r) => r.id)) }
      let s = await seen(C)
      check('no limit set: the role sees every lead of the branch', s.has(eWalk) && s.has(eWeb) && s.has(eGiven))

      await applyTenant(tx, S)
      await setRoleLeadSources(tx, S, 'ls_test_role', [walk.id])
      const [r] = await tx.select().from(roles).where(eq(roles.key, 'ls_test_role'))
      check('the choice is saved on the role', r.leadSources?.length === 1 && r.leadSources[0] === walk.id)
      s = await seen(C)
      check(`only ${walk.value}: the ${web.value} lead is hidden`, s.has(eWalk) && !s.has(eWeb), JSON.stringify([...s].length))
      check('a lead given to them shows whatever its source', s.has(eGiven))
      const mine = await (async () => { await applyTenant(tx, C); return createEnquiry(tx, C, { person: { firstName: 'Mine', phone: '9000000704' }, departmentId: dept.id, sourceId: web.id, proposedFee: 100000, lead: { visited: false, callDone: false } }) })()
      s = await seen(C)
      check('a lead they added shows whatever its source', s.has(mine.enquiry.id))
      const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from enquiries where id = ${eWeb}`)).rows
      check('the database hides it too (not only the list)', n === 0)
      s = await seen(O)
      check('another role without a limit still sees all', s.has(eWalk) && s.has(eWeb))
      s = await seen(S)
      check('super admin sees all', s.has(eWalk) && s.has(eWeb))

      // a second role without a limit lifts it
      await tx.insert(userRoles).values({ userId: cou.id, role: 'counselor' })
      s = await seen(C)
      check('a person with another role that has no limit sees every lead', s.has(eWeb))
      await tx.delete(userRoles).where(and(eq(userRoles.userId, cou.id), eq(userRoles.role, 'counselor')))

      // ---- Lead distribution: pick branches, sources and follow-up, and only those leads are handed out ----
      await applyTenant(tx, S)
      const [b2] = await tx.insert(branches).values({ code: 'LS2', name: 'Lead Sources Test 2' }).returning()
      const [b3] = await tx.insert(branches).values({ code: 'LS3', name: 'Lead Sources Test 3' }).returning()
      const inB = async (br: string, n: string, phone: string, sourceId: string) => { const O2: Actor = { userId: other.id, role: 'counselor', branchId: br }; await applyTenant(tx, O2); const id = (await createEnquiry(tx, O2, { person: { firstName: n, phone }, departmentId: dept.id, sourceId, proposedFee: 100000, lead: { visited: false, callDone: false } })).enquiry.id; await tx.execute(sql`update enquiries set assigned_to = null where id = ${id}`); return id }
      const w2 = await inB(b2.id, 'WebB', '9000000711', web.id), w3 = await inB(b3.id, 'WebC', '9000000712', web.id), k2 = await inB(b2.id, 'WalkB', '9000000713', walk.id)
      await applyTenant(tx, S)
      await tx.execute(sql`update enquiries set assigned_to = null where id in (${eWalk}, ${eWeb})`)
      const base = { kind: 'lead' as const, statuses: ['new' as const], branchIds: [a.id, b2.id], sourceIds: [web.id] }
      const ids = new Set((await poolList(tx, S, base)).map((r) => r.id))
      check(`branches A + B, only ${web.value}: just those leads`, ids.has(eWeb) && ids.has(w2) && !ids.has(w3) && !ids.has(k2) && !ids.has(eWalk), JSON.stringify([...ids].length))
      const pool = await leadPool(tx, S, base)
      check('the count matches, by branch', pool.available === 2 && pool.byBranch.some((x) => x.code === 'LS2' && x.n === 1), JSON.stringify(pool.byBranch))
      await tx.execute(sql`update enquiries set next_follow_up = current_date - 1 where id = ${w2}`)
      const due = new Set((await poolList(tx, S, { ...base, followUp: 'due' })).map((r) => r.id))
      const none = new Set((await poolList(tx, S, { ...base, followUp: 'none' })).map((r) => r.id))
      check('follow-up due today or overdue / none set', due.has(w2) && !due.has(eWeb) && none.has(eWeb) && !none.has(w2))
      const out = await distributeLeads(tx, S, { ...base, telecallerIds: [cou.id], perPerson: 50 })
      const got = (await tx.execute<{ id: string }>(sql`select id from enquiries where assigned_to = ${cou.id} and id in (${eWeb}, ${w2}, ${w3}, ${k2}, ${eWalk})`)).rows.map((r) => r.id)
      check('assigning gives exactly those leads to the person', out.total === 2 && got.length === 2 && got.includes(eWeb) && got.includes(w2), JSON.stringify(out))

      // ---- Leads → Take ----
      const T: Actor = { userId: cou.id, role: 'telecaller', roles: ['ls_test_role'], perms: [...perms, 'lead:take'], branchId: a.id }
      await applyTenant(tx, T)
      await throws(tx, 'without the tick a lead cannot be taken', () => takeLead(tx, C, k2), /Forbidden: take lead/)
      await applyTenant(tx, S)
      await tx.execute(sql`update enquiries set assigned_to = null where id = ${eWalk}`)
      await applyTenant(tx, T)
      await takeLead(tx, T, eWalk)
      const [tk] = (await tx.execute<{ a: string | null }>(sql`select assigned_to as a from enquiries where id = ${eWalk}`)).rows
      check('Take puts the lead in their My Leads', tk.a === cou.id)
      await throws(tx, 'taking it again says it is already theirs', () => takeLead(tx, T, eWalk), /already yours/)
      await applyTenant(tx, S)
      await tx.execute(sql`update enquiries set assigned_to = ${other.id} where id = ${eWeb}`)
      await applyTenant(tx, T)
      await throws(tx, 'a lead someone holds cannot be taken', () => takeLead(tx, T, eWeb), /already with LS Other|Lead not found/)

      await applyTenant(tx, S)
      await throws(tx, 'an empty pick is refused', () => setRoleLeadSources(tx, S, 'ls_test_role', []), /at least one/)
      await throws(tx, 'super admin cannot be limited', () => setRoleLeadSources(tx, S, 'super_admin', [walk.id]), /cannot be changed/)
      await applyTenant(tx, O)
      await throws(tx, 'only who edits roles can set it', () => setRoleLeadSources(tx, O, 'ls_test_role', null), /Forbidden/)
      await applyTenant(tx, S)
      await setRoleLeadSources(tx, S, 'ls_test_role', null)
      s = await seen(C)
      check('All leads again: everything shows', s.has(eWeb))
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  await pool.end()
  const { redis } = await import('../lib/redis'); redis.disconnect()
  process.exit(failed ? 1 : 0)
}
main()
