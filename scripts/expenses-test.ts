// Expenses against the real DB, in ONE rolled-back transaction: who may see / add / edit / delete, branch isolation,
// proof files, categories (head office only), the totals and the net profit.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, expenseCategories, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { todayIST } from '../lib/ist'
import { arrangeNav, cleanLayout } from '../lib/panel/nav-layout'
import { getNavLayout, saveNavLayout } from '../modules/users/nav'
import {
  createExpense, deleteExpense, deleteExpenseFile, expenseReport, getExpenseFile, saveExpenseCategory, setExpenseCategoryActive, updateExpense, uploadExpenseFile,
} from '../modules/expenses/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? '')
    check(name, !match || match.test(msg), match ? msg.slice(0, 120).replace(/\s+/g, ' ') : '')
  }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 32), Buffer.from('%%EOF')])
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)])

async function main() {
  const today = todayIST()
  const period = { from: `${today.slice(0, 8)}01`, to: today }
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'XA1', name: 'Exp A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'XB1', name: 'Exp B' }).returning()
      const mk = async (branchId: string | null, email: string) => (await tx.insert(users).values({ branchId, name: email, email, passwordHash: 'x' }).returning())[0]
      const acc: Actor = { userId: (await mk(a.id, 'xa@test.invalid')).id, role: 'accountant', branchId: a.id }
      const mgrA: Actor = { userId: (await mk(a.id, 'xm@test.invalid')).id, role: 'branch_manager', branchId: a.id }
      const trainer: Actor = { userId: (await mk(a.id, 'xt@test.invalid')).id, role: 'trainer', branchId: a.id }
      const counselor: Actor = { userId: (await mk(a.id, 'xc@test.invalid')).id, role: 'counselor', branchId: a.id }
      const mgrB: Actor = { userId: (await mk(b.id, 'xb@test.invalid')).id, role: 'branch_manager', branchId: b.id }
      const head: Actor = { userId: (await mk(null, 'xh@test.invalid')).id, role: 'super_admin', branchId: null }
      const [rent] = await tx.select().from(expenseCategories).where(sql`lower(name) = 'rent'`)
      check('categories are seeded', !!rent)

      // ---- adding --------------------------------------------------------------------------------------------------
      await as(tx, acc)
      const e1 = await createExpense(tx, acc, { categoryId: rent.id, amount: 12000.5, spentOn: period.from, remark: 'October rent', paidTo: 'Landlord', branchId: b.id })
      const r1 = await expenseReport(tx, acc, { ...period, branchId: null })
      check('the accountant adds an expense: in paise, in their own branch (a branch cannot pick another)', r1.rows.length === 1 && r1.rows[0].amount === 1200050 && r1.rows[0].branchId === a.id, JSON.stringify(r1.rows[0]?.branchId))
      check('totals and net profit = collected - expenses', r1.total === 1200050 && r1.net === r1.collected - r1.total && r1.byCategory[0]?.name === rent.name)
      await throws(tx, 'a remark is required', () => createExpense(tx, acc, { categoryId: rent.id, amount: 10, spentOn: today, remark: '' }), /remark/)
      await throws(tx, 'no future dates', () => createExpense(tx, acc, { categoryId: rent.id, amount: 10, spentOn: '2999-01-01', remark: 'later' }), /future/)
      await throws(tx, 'no zero amounts', () => createExpense(tx, acc, { categoryId: rent.id, amount: 0, spentOn: today, remark: 'nothing' }))

      // ---- "Other" says what it was ----------------------------------------------------------------------------------
      const [other] = await tx.select().from(expenseCategories).where(sql`lower(name) = 'other'`)
      await throws(tx, '"Other" without saying what it was is refused', () => createExpense(tx, acc, { categoryId: other.id, amount: 50, spentOn: today, remark: 'misc thing' }), /Other/)
      const eo = await createExpense(tx, acc, { categoryId: other.id, amount: 50, spentOn: today, remark: 'for the office', otherLabel: 'Diwali decoration' })
      const ro = (await expenseReport(tx, acc, period)).rows.find((x) => x.id === eo.id)
      check('"Other" shows as "Other: <what>" and is searchable', ro?.category === 'Other: Diwali decoration' && (await expenseReport(tx, acc, { ...period, q: 'diwali' })).rows.length === 1, ro?.category)
      await createExpense(tx, acc, { categoryId: rent.id, amount: 1, spentOn: today, remark: 'rent bit', otherLabel: 'ignored' }).then(async (x) => {
        check('any other category keeps no "Other" text', (await expenseReport(tx, acc, period)).rows.find((y) => y.id === x.id)?.otherLabel === null)
        await tx.execute(sql`reset role`); await tx.execute(sql`delete from expenses where id in (${x.id}, ${eo.id})`); await as(tx, acc)
      })

      // ---- proof ---------------------------------------------------------------------------------------------------
      const f1 = await uploadExpenseFile(tx, acc, { expenseId: e1.id, fileName: 'bill"1.pdf', bytes: PDF })
      const got = await getExpenseFile(tx, acc, f1.id)
      check('proof uploaded and downloaded byte for byte, name cleaned', !!got && Buffer.compare(got.data, PDF) === 0 && got.mime === 'application/pdf' && got.fileName === 'bill_1.pdf')
      await throws(tx, 'an .exe as proof is refused', () => uploadExpenseFile(tx, acc, { expenseId: e1.id, fileName: 'x.pdf', bytes: EXE }), /picture|PDF/)
      check('the list carries the proof', (await expenseReport(tx, acc, period)).rows[0].files.length === 1)

      // ---- ticks ---------------------------------------------------------------------------------------------------
      await as(tx, trainer)
      await throws(tx, 'a trainer cannot see expenses', () => expenseReport(tx, trainer, period), /Forbidden/)
      check('a trainer cannot open the proof', (await getExpenseFile(tx, trainer, f1.id)) === null)
      check('the database shows a trainer no expenses either', (await tx.execute(sql`select id from expenses`)).rows.length === 0)
      await as(tx, counselor)
      await throws(tx, 'a counselor cannot add expenses', () => createExpense(tx, counselor, { categoryId: rent.id, amount: 5, spentOn: today, remark: 'tea' }), /Forbidden/)
      await as(tx, acc)
      await throws(tx, 'the accountant cannot delete (no tick by default)', () => deleteExpense(tx, acc, e1.id), /Forbidden/)
      await updateExpense(tx, acc, e1.id, { categoryId: rent.id, amount: 13000, spentOn: period.from, remark: 'October rent (revised)' })
      check('the accountant edits it', (await expenseReport(tx, acc, period)).total === 1300000)

      // ---- isolation -----------------------------------------------------------------------------------------------
      await as(tx, mgrB)
      check('another branch sees none of it', (await expenseReport(tx, mgrB, period)).count === 0 && (await getExpenseFile(tx, mgrB, f1.id)) === null)
      await throws(tx, 'another branch cannot edit it', () => updateExpense(tx, mgrB, e1.id, { categoryId: rent.id, amount: 1, spentOn: today, remark: 'hijack' }), /not found/)
      await throws(tx, 'another branch cannot delete it', () => deleteExpense(tx, mgrB, e1.id), /not found/)
      await createExpense(tx, mgrB, { categoryId: rent.id, amount: 500, spentOn: today, remark: 'B rent' })

      // ---- head office ---------------------------------------------------------------------------------------------
      await as(tx, head)
      await createExpense(tx, head, { categoryId: rent.id, amount: 100, spentOn: today, remark: 'Head office rent', branchId: null })
      const all = await expenseReport(tx, head, { ...period, branchId: null })
      const mine = (r: typeof all) => r.rows.filter((x) => [a.id, b.id, null].includes(x.branchId) && /rent/i.test(x.remark))
      check('head office sees every branch and its own', mine(all).length === 3 && all.byBranch.some((x) => x.name === 'Head office'))
      check('head office narrows to one branch', (await expenseReport(tx, head, { ...period, branchId: b.id })).rows.every((x) => x.branchId === b.id))
      const c = await saveExpenseCategory(tx, head, { name: 'Test category XYZ' })
      await throws(tx, 'category names are unique (ignoring case)', () => saveExpenseCategory(tx, head, { name: 'test CATEGORY xyz' }), /already/)
      await setExpenseCategoryActive(tx, head, c.id, false)
      await as(tx, acc)
      await throws(tx, 'a switched-off category is not offered', () => createExpense(tx, acc, { categoryId: c.id, amount: 1, spentOn: today, remark: 'x x x' }), /switched off/)
      await throws(tx, 'a branch cannot keep categories', () => saveExpenseCategory(tx, mgrA, { name: 'Branch cat' }), /head office/)

      // ---- delete --------------------------------------------------------------------------------------------------
      await as(tx, mgrA)
      await deleteExpenseFile(tx, mgrA, f1.id)
      check('the manager removes a proof file', (await getExpenseFile(tx, mgrA, f1.id)) === null)
      await deleteExpense(tx, mgrA, e1.id)
      check('the manager deletes the expense', (await expenseReport(tx, mgrA, period)).count === 0)
      const bin = await tx.execute(sql`select kind from recycle_archive where entity_id = ${e1.id}`)
      check('it waits in the Recycle Bin', bin.rows.length === 1 && bin.rows[0].kind === 'expense')
      // ---- each person's own menu ----------------------------------------------------------------------------------
      await as(tx, acc)
      check('no layout saved: the standard menu', (await getNavLayout(tx, acc)) === null)
      await saveNavLayout(tx, acc, { groups: [{ title: '  Money  ', items: ['Expenses', 'Collection', 'Expenses', 'NotAPage'] }], hidden: ['Leads', 'Dashboard'] })
      const saved = await getNavLayout(tx, acc)
      check('saved: titles trimmed, unknown and repeated pages dropped, the dashboard never hidden', JSON.stringify(saved) === JSON.stringify({ groups: [{ title: 'Money', items: ['Expenses', 'Collection'] }], hidden: ['Leads'] }), JSON.stringify(saved))
      await as(tx, mgrA)
      check('another person never reads it', (await getNavLayout(tx, mgrA)) === null && (await tx.execute(sql`select 1 from user_nav_layouts`)).rows.length === 0)
      await as(tx, acc)
      await saveNavLayout(tx, acc, null)
      check('back to the standard menu', (await getNavLayout(tx, acc)) === null)
      const nav = arrangeNav(['Dashboard', 'Expenses', 'Collection', 'Leads'], { groups: [{ title: 'Money', items: ['Expenses', 'Fees'] }], hidden: ['Leads', 'Fees'] })
      check('arranged: own group first, pages without permission dropped, the rest in their usual groups', JSON.stringify(nav) === JSON.stringify({ groups: [{ title: 'Money', items: ['Expenses'] }, { title: 'Overview', items: ['Dashboard', 'Leads'] }, { title: 'Reports', items: ['Collection'] }], hidden: ['Leads'] }), JSON.stringify(nav))
      await throws(tx, 'a group needs a name', async () => cleanLayout({ groups: [{ title: ' ', items: [] }], hidden: [] }), /name/)

      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `${failed} FAILED` : 'all checks passed (transaction rolled back, DB untouched)')
  process.exit(failed ? 1 : 0)
}
main()
