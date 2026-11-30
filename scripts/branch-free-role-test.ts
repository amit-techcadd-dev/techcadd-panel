// Roles that work without a branch (roles.no_branch, e.g. Campus Coordinator), in ONE rolled-back transaction: a login
// with only such roles is made with no branch; a branch role still needs one; such a login cannot be given a branch role.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { users } from '../lib/db/schema'
import { applyTenant, type Actor } from '../lib/db/withTenant'
import { createUser, setUserRoles } from '../modules/users/service'
import { loadUserStateIn } from '../modules/auth/account'
import { saveRole } from '../modules/roles/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [{ no_branch }] = (await tx.execute<{ no_branch: boolean }>(sql`select no_branch from roles where key = 'campus_coordinator'`)).rows
      check('Campus Coordinator works without a branch', no_branch === true)
      const [u] = await tx.insert(users).values({ name: 'ho', email: 'ho@branchfree.test.invalid', passwordHash: 'x' }).returning()
      await tx.execute(sql`insert into user_roles (user_id, role) values (${u.id}, 'super_admin')`)
      const ho: Actor = { userId: u.id, role: 'super_admin', branchId: null }
      await applyTenant(tx, ho)
      const try_ = async (f: () => Promise<unknown>) => { await tx.execute(sql`savepoint s`); try { await f(); await tx.execute(sql`release savepoint s`); return '' } catch (e) { await tx.execute(sql`rollback to savepoint s`); return (e as Error).message } }

      const made = await createUser(tx, ho, { name: 'Coord', email: 'coord@branchfree.test.invalid', roles: ['campus_coordinator'], branchId: null })
      check('a campus coordinator is added with no branch', made.user.branchId === null)
      const st = await loadUserStateIn(tx, made.user.id)
      check('their live state lets them in without a branch', !!st?.branchFree && st.perms.includes('campus:read'))
      const err = await try_(() => createUser(tx, ho, { name: 'Mix', email: 'mix@branchfree.test.invalid', roles: ['campus_coordinator', 'counselor'], branchId: null }))
      check('with a branch role too, a branch is needed', /branch/i.test(err) && /Counselor/.test(err), err)
      const err2 = await try_(() => setUserRoles(tx, ho, made.user.id, ['campus_coordinator', 'trainer']))
      check('a no-branch login given a branch role: asked for the branch they work in', /Pick the branch/.test(err2) && /Trainer/.test(err2), err2)
      // the roles screen asks for the branch and saves it with the roles (head office)
      const [br] = (await tx.execute<{ id: string }>(sql`select id from branches order by created_at limit 1`)).rows
      if (br) {
        await setUserRoles(tx, ho, made.user.id, ['campus_coordinator', 'trainer'], { branchId: br.id })
        const [after] = (await tx.execute<{ branch_id: string | null }>(sql`select branch_id from users where id = ${made.user.id}`)).rows
        const held = (await tx.execute<{ role: string }>(sql`select role::text from user_roles where user_id = ${made.user.id} order by role`)).rows.map((r) => r.role)
        check('…with the branch picked: the branch becomes theirs and the roles are saved', after.branch_id === br.id && held.join() === 'campus_coordinator,trainer', JSON.stringify({ after, held }))
      }
      // a fresh no-branch login still holds the role, so it cannot stop working without a branch
      await createUser(tx, ho, { name: 'Coord2', email: 'coord2@branchfree.test.invalid', roles: ['campus_coordinator'], branchId: null })
      const err3 = await try_(() => saveRole(tx, ho, { key: 'campus_coordinator', name: 'Campus Coordinator', permissions: ['campus:read'], noBranch: false }))
      check('the role cannot stop working without a branch while such a login holds it', /no branch/i.test(err3), err3)
      const custom = await saveRole(tx, ho, { name: 'College Desk Test', permissions: ['campus:read'], noBranch: true })
      const [{ nb }] = (await tx.execute<{ nb: boolean }>(sql`select no_branch as nb from roles where key = ${custom}`)).rows
      check('a new role can be made to work without a branch', nb === true)
      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  await pool.end()
  console.log(failed ? `${failed} FAILED` : 'all passed')
  process.exit(failed ? 1 : 0)
}
main()
