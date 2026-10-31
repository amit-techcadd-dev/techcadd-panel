// Bulk Upload against the real DB, in ONE rolled-back transaction: the sample sheet reads back, each kind uploads
// through the real services (follow-ups, status, back-dated days, staff), re-uploading skips, "check" saves nothing,
// bad rows are reported by line, nothing is sent, and the ticks decide who may upload what.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { headerKey, KINDS, sampleColumns, type Kind } from '../lib/import/bulk-spec'
import { readCsv, readSheet, sampleXlsx } from '../lib/import/workbook'
import { mayUpload, sampleBook, uploadRows } from '../modules/import/bulk'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
const csv = (rows: string[][]) => readCsv(rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n'))
const one = async <T,>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute<T & Record<string, unknown>>(q)).rows[0] as T

async function main() {
  // the sample: every column a kind offers reads back to its own key; the xlsx opens again
  for (const k of Object.keys(KINDS) as Kind[]) {
    const cols = sampleColumns(k, [...KINDS[k].fields.map((f) => f.key), ...(KINDS[k].followUps ?? []).map((f) => `fu_${f.key}`)], 3)
    check(`${k}: every sample header maps back to its column`, cols.every((c) => headerKey(k, c.label + (c.field.required ? ' *' : '')) === c.key), cols.filter((c) => headerKey(k, c.label) !== c.key).map((c) => c.label).join(', '))
  }
  const x = sampleXlsx({ title: 'T', columns: [{ label: 'First name', required: true, hint: '', example: 'Riya' }, { label: 'Course', required: false, list: 'Courses', hint: '', example: 'AutoCAD' }], lists: { Courses: ['AutoCAD', 'Revit'] }, notes: ['n'] })
  const back = readSheet(x)
  check('the sample .xlsx reads back: headers and the example row', JSON.stringify(back.slice(0, 2)) === JSON.stringify([['First name *', 'Course'], ['e.g. Riya', 'e.g. AutoCAD']]), JSON.stringify(back.slice(0, 2)))

  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'BU1', name: 'Bulk A' }).returning()
      const mk = async (email: string, name = email) => (await tx.insert(users).values({ branchId: a.id, name, email, passwordHash: 'x' }).returning())[0]
      const mgr: Actor = { userId: (await mk('bu-m@test.invalid', 'Bulk Manager')).id, role: 'branch_manager', branchId: a.id }
      const staff = await mk('bu-s@test.invalid', 'Seema Staff')
      const counselor: Actor = { userId: staff.id, role: 'counselor', branchId: a.id }
      const [dept] = await tx.select().from(departments).limit(1)
      const sentBefore = Number((await one<{ n: number }>(tx, sql`select count(*)::int as n from notifications`)).n)
      await as(tx, mgr)

      check('the branch manager may upload every kind; a counselor none (no tick by default)', (Object.keys(KINDS) as Kind[]).every((k) => mayUpload(mgr, k)) && !mayUpload(counselor, 'leads'))
      const book = await sampleBook(tx, mgr, 'leads', ['source', 'status'], 2)
      check('the sample carries drop-down lists and instructions', book.lists['Lead statuses']?.includes('not_joined') && !!book.lists['Sources'] && !book.lists['Yes / No'] && book.notes.length > 3 && book.columns.some((c) => c.label === 'Follow-up 2 date'))

      // ---- random calls with two follow-ups (out of order in the sheet), staff by e-mail, a back-dated day
      const callSheet = csv([
        ['Call date', 'First name *', 'Phone *', 'Status', 'What the caller said', 'Next follow-up date', 'Received by', 'Follow-up 1 date', 'Follow-up 1 status', 'Follow-up 1 what they said', 'Follow-up 2 date', 'Follow-up 2 status', 'Follow-up 2 by', 'Nonsense'],
        ['e.g. 15-10-2026', 'e.g. Riya', 'e.g. 9876500001', '', '', '', '', '', '', '', '', '', '', ''],
        ['01-09-2026', 'Aarav', '+91 98880 00001', 'Will visit', 'Asked fees', '25-09-2026', 'bu-s@test.invalid', '10-09-2026', 'In process', 'Busy', '05-09-2026', '', 'Seema Staff', 'x'],
        ['02-09-2026', 'Bad', '12345', '', '', '', '', '', '', '', '', '', '', ''],
        ['03-09-2026', 'Chitra', '9888000003', 'No plan', '', '', 'Nobody Here', '', '', '', '', '', '', ''],
      ])
      const chk = await uploadRows(tx, mgr, 'calls', callSheet, true)
      check('check only: reports, saves nothing', chk.checkOnly && chk.created === 1 && chk.rejects.length === 2 && Number((await one<{ n: number }>(tx, sql`select count(*)::int as n from calls where branch_id = ${a.id}`)).n) === 0, JSON.stringify(chk))
      check('problems come with their line and reason', chk.rejects.some((r) => r.line === 4 && /10-digit/.test(r.reason)) && chk.rejects.some((r) => r.line === 5 && /Nobody Here/.test(r.reason)), JSON.stringify(chk.rejects))
      check('unknown columns are named and left out', chk.ignored.includes('Nonsense'))
      const up = await uploadRows(tx, mgr, 'calls', callSheet, false)
      check('upload: the good call and its 2 follow-ups saved', up.created === 1 && up.followUps === 2, JSON.stringify(up))
      const call = await one<{ id: string; day: string; status: string; follow: string; by: string }>(tx, sql`select c.id, (c.called_at at time zone 'Asia/Kolkata')::date::text as day, c.status, c.follow_up_date::text as follow, u.email as by
        from calls c left join users u on u.id = c.received_by where c.branch_id = ${a.id}`)
      check('the call: its own day, received by the staff named, the row status and next date after the follow-ups', call.day === '2026-09-01' && call.by === 'bu-s@test.invalid' && call.status === 'Will visit' && call.follow === '2026-09-25', JSON.stringify(call))
      const fus = (await tx.execute<{ day: string; status: string; by: string }>(sql`select (f.called_at at time zone 'Asia/Kolkata')::date::text as day, f.status, u.name as by from call_followups f left join users u on u.id = f.by_user where f.call_id = ${call.id} order by f.called_at`)).rows
      check('follow-ups in date order, each with its day, status and who made it', fus.length === 2 && fus[0].day === '2026-09-05' && fus[0].by === 'Seema Staff' && fus[1].day === '2026-09-10' && fus[1].status === 'Will visit' && fus[1].by === 'Bulk Manager', JSON.stringify(fus))
      const again = await uploadRows(tx, mgr, 'calls', callSheet, false)
      check('the same file again: skipped, nothing doubled', again.created === 0 && again.skipped === 1)

      // ---- leads: one with follow-ups ending not joined, one visited enquiry
      const leadSheet = csv([
        ['Reference no.', 'Date', 'First name', 'Phone', 'Course category', 'Visited?', 'Interest %', 'Status', 'Not-joined reason', 'Assigned to', 'Follow-up 1 date', 'Follow-up 1 what they said', 'Follow-up 2 date'],
        ['L-1', '15-08-2026', 'Dev', '9888000011', dept.name, 'No', '60%', 'dead', '', 'Seema Staff', '18-08-2026', 'Thinking', '22-08-2026'],
        ['L-2', '16-08-2026', 'Esha', '9888000012', dept.name, 'Yes', '', 'demo', '', '', '', '', ''],
        ['L-3', '16-08-2026', 'Farah', '9888000013', 'No Such Category', '', '', '', '', '', '', '', ''],
      ])
      const lu = await uploadRows(tx, mgr, 'leads', leadSheet, false)
      check('leads: 2 uploaded with 2 follow-ups, 1 reported', lu.created === 2 && lu.followUps === 2 && lu.rejects.length === 1 && /No Such Category/.test(lu.rejects[0].reason), JSON.stringify(lu))
      const l1 = await one<{ status: string; visited: boolean; day: string; by: string; pct: number; events: number }>(tx, sql`select e.status, e.visited, (e.created_at at time zone 'Asia/Kolkata')::date::text as day, u.name as by, e.interest_pct as pct,
        (select count(*)::int from enquiry_events v where v.enquiry_id = e.id) as events from enquiries e left join users u on u.id = e.assigned_to where e.legacy_ref = 'L-1' and e.branch_id = ${a.id}`)
      check('lead: its day, assigned staff, interest, history (new + 2 follow-ups + dead), ends dead', l1.status === 'dead' && !l1.visited && l1.day === '2026-08-15' && l1.by === 'Seema Staff' && l1.pct === 60 && l1.events === 4, JSON.stringify(l1))
      const l2 = await one<{ status: string; visited: boolean }>(tx, sql`select status, visited from enquiries where legacy_ref = 'L-2' and branch_id = ${a.id}`)
      check('visited enquiry at demo', l2.status === 'demo' && l2.visited)
      check('leads again: skipped by reference no.', (await uploadRows(tx, mgr, 'leads', leadSheet, false)).skipped === 2)

      // ---- admissions, then payments against them, then expenses
      const regs = await uploadRows(tx, mgr, 'registrations', csv([
        ['Old registration no.', 'First name', 'Phone', 'Course category', 'Admission date', 'Total fee', 'Paid so far', 'Next installment date', 'Next installment amount', 'Status'],
        ['OLD-1', 'Gagan', '9888000021', dept.name, '01-07-2026', '₹30,000', '10,000', '01-11-2026', '10000', 'active'],
        ['OLD-2', 'Harsh', '9888000022', dept.name, '01-07-2026', '20000', '25000', '', '', ''],
      ]), false)
      check('admissions: 1 uploaded, paid more than the fee reported', regs.created === 1 && regs.rejects.length === 1 && /more than the total/.test(regs.rejects[0].reason), JSON.stringify(regs))
      const bal = await one<{ balance: number }>(tx, sql`select b.balance from v_fee_balance b join registrations r on r.id = b.registration_id where r.legacy_reg_no = 'OLD-1'`)
      check('the opening balance is kept', Number(bal.balance) === 2000000, JSON.stringify(bal))
      const modes = (await tx.execute<{ value: string }>(sql`select value from lookups where kind = 'payment_mode' and is_active order by sort_order limit 1`)).rows
      const pay = await uploadRows(tx, mgr, 'payments', csv([
        ['Registration no.', 'Paid on', 'Amount', 'Mode of payment', 'Next installment date', 'Next installment amount'],
        ['OLD-1', '05-10-2026', '5000', modes[0].value, '01-11-2026', '15000'],
        ['NOPE-9', '05-10-2026', '5000', modes[0].value, '', ''],
      ]), false)
      check('payments: by the old registration no., a receipt made; an unknown student reported', pay.created === 1 && pay.rejects.length === 1 && /NOPE-9/.test(pay.rejects[0].reason), JSON.stringify(pay))
      const exp = await uploadRows(tx, mgr, 'expenses', csv([
        ['Date', 'Category', 'What was it (Other)', 'Amount', 'Remark'],
        ['01-10-2026', 'Rent', '', '15000', 'October rent'],
        ['02-10-2026', 'Other', 'Courier', '200', 'Docs to head office'],
        ['02-10-2026', 'Other', '', '200', 'No label'],
      ]), false)
      check('expenses: 2 uploaded, "Other" without saying what reported', exp.created === 2 && exp.rejects.length === 1, JSON.stringify(exp))

      await tx.execute(sql`reset role`) // counted as the owner, as before
      check('nothing was sent to anyone (no messages queued)', Number((await one<{ n: number }>(tx, sql`select count(*)::int as n from notifications`)).n) === sentBefore)
      await as(tx, counselor)
      let refused = false
      try { await uploadRows(tx, counselor, 'leads', leadSheet, true) } catch (e) { refused = /Forbidden/.test(String(e)) }
      check('without the "Bulk upload" tick: refused', refused)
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
