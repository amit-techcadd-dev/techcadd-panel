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

      check('the branch manager may upload every kind but website, college and B2B leads (head office’s); a counselor none (no tick by default)', (Object.keys(KINDS) as Kind[]).every((k) => mayUpload(mgr, k) === (k !== 'web_leads' && k !== 'college_leads' && k !== 'b2b_leads')) && !mayUpload(counselor, 'leads'))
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
      // ---- the newer kinds -----------------------------------------------------------------------------------------------
      await as(tx, mgr)
      const det = await uploadRows(tx, mgr, 'student_details', csv([
        ['Registration no.', 'E-mail', 'Father’s name', 'Gender', 'Date of birth', 'Address'],
        ['OLD-1', 'gagan@example.com', 'Harpal Singh', 'Male', '12/03/2004', 'Model Town'],
        ['OLD-1', '', '', '', '', ''],
        ['NOPE-1', 'x@example.com', '', '', '', ''],
      ]), false)
      const gp = await one<{ email: string; father: string; gender: string; dob: string }>(tx, sql`select p.email, p.father_name as father, p.gender, p.dob::text as dob from persons p join registrations r on r.person_id = p.id where r.legacy_reg_no = 'OLD-1'`)
      check('student details: filled cells change, an empty row changes nothing, an unknown student reported', det.created === 1 && det.skipped === 1 && det.rejects.length === 1 && gp.email === 'gagan@example.com' && gp.father === 'Harpal Singh' && gp.gender === 'male' && gp.dob === '2004-03-12', JSON.stringify([det, gp]))
      const disc = await uploadRows(tx, mgr, 'discounts', csv([['Registration no.', 'Discount', 'Reason'], ['OLD-1', '1000', 'Sibling discount'], ['OLD-1', '1000', 'Sibling discount']]), false)
      check('discounts: given once, the same row again skipped', disc.created === 1 && disc.skipped === 1, JSON.stringify(disc))

      const cats = await uploadRows(tx, mgr, 'course_categories', csv([['Category name', 'Category head'], ['Bulk Test Cat', 'Er. Test'], [dept.name, '']]), false)
      check('course categories: a new one added (waiting for head office from a branch), an existing one skipped', cats.created === 1 && cats.skipped === 1, JSON.stringify(cats))
      const crs = await uploadRows(tx, mgr, 'courses', csv([['Course category', 'Course name', 'Fee', 'Duration (weeks)'], [dept.name, 'Bulk Test Course', '18,000', '12'], [dept.name, 'Bulk Bad Weeks', '100', 'twelve']]), false)
      const cr = await one<{ status: string; fee: number }>(tx, sql`select status, base_fee as fee from courses where title = 'Bulk Test Course'`)
      check('courses: added with its fee (a branch’s waits for approval); bad weeks reported', crs.created === 1 && crs.rejects.length === 1 && cr.status === 'pending' && Number(cr.fee) === 1800000, JSON.stringify([crs, cr]))

      const st = await uploadRows(tx, mgr, 'staff', csv([['Name', 'E-mail', 'Roles'], ['New Telecaller', 'bu-new@test.invalid', 'Telecaller, Front Desk'], ['Too Big', 'bu-big@test.invalid', 'Super Admin'], ['Again', 'bu-s@test.invalid', 'Counselor']]), false)
      const roles = (await tx.execute<{ role: string }>(sql`select ur.role from user_roles ur join users u on u.id = ur.user_id where u.email = 'bu-new@test.invalid' order by 1`)).rows.map((x) => x.role)
      check('staff: a login with two roles; a role above one’s own refused; an e-mail already there skipped', st.created === 1 && st.skipped === 1 && st.rejects.length === 1 && roles.join() === 'front_desk,telecaller', JSON.stringify([st, roles]))

      const bt = await uploadRows(tx, mgr, 'batches', csv([['Batch name', 'Course category', 'Days', 'Start time', 'End time', 'Students (registration nos.)'], ['Bulk Morning', dept.name, 'Mon-Fri', '9:30', '11:00 am', 'OLD-1'], ['Bulk Morning', dept.name, '', '', '', 'OLD-1']]), false)
      const bm = await one<{ days: number[]; start: string; members: number }>(tx, sql`select b.days, b.start_time::text as start, (select count(*)::int from batch_members m where m.batch_id = b.id) as members from batches b where b.name = 'Bulk Morning'`)
      check('batches: made with its schedule and students; the same batch again skipped', bt.created === 1 && bt.skipped === 1 && JSON.stringify(bm.days) === '[1,2,3,4,5]' && bm.start.startsWith('09:30') && bm.members === 1, JSON.stringify([bt, bm]))
      const att = await uploadRows(tx, mgr, 'attendance', csv([['Batch', 'Date', 'Registration no.', 'Present?'], ['Bulk Morning', '30-10-2026', 'OLD-1', 'P'], ['Bulk Morning', '30-10-2026', 'OLD-1', 'Yes'], ['Bulk Morning', '01-01-2999', 'OLD-1', 'A']]), false)
      check('attendance: marked, the same mark again skipped, a future day reported', att.created === 1 && att.skipped === 1 && att.rejects.length === 1, JSON.stringify(att))
      const bmem = await uploadRows(tx, mgr, 'batch_members', csv([['Batch', 'Registration no.'], ['Bulk Morning', 'OLD-1'], ['No Batch', 'OLD-1']]), false)
      check('students into batches: already in skipped, an unknown batch reported', bmem.skipped === 1 && bmem.rejects.length === 1, JSON.stringify(bmem))
      check('every kind maps back from its sample headers (new kinds too)', (['student_details', 'discounts', 'courses', 'course_categories', 'staff', 'batches', 'batch_members', 'attendance'] as Kind[]).every((k) => KINDS[k].fields.every((f) => headerKey(k, f.label) === f.key)))

      // ---- transfers and website leads ------------------------------------------------------------------------------------
      await tx.execute(sql`reset role`)
      await tx.insert(branches).values({ code: 'BU2', name: 'Bulk B', city: 'Bulkpur', websiteHost: 'bulkb.example.com' }).returning()
      // the branch moved to must be open (checked on the server's own connection): one already in the database
      const open = await one<{ code: string; name: string } | undefined>(tx, sql`select code, name from branches where status = 'active' and is_active and id <> ${a.id} order by created_at limit 1`)
      const headUser = (await tx.insert(users).values({ branchId: null, name: 'Bulk Head', email: 'bu-h@test.invalid', passwordHash: 'x' }).returning())[0]
      await as(tx, mgr)
      if (open) {
        const tr = await uploadRows(tx, mgr, 'transfers', csv([['Registration no.', 'To branch', 'Reason'], ['OLD-1', open.code, 'Family moved there'], ['OLD-1', open.name, 'Again'], ['NOPE-2', open.code, 'Unknown student']]), false)
        check('transfers: asked once (branch by code or name), already waiting skipped, unknown student reported', tr.created === 1 && tr.skipped === 1 && tr.rejects.length === 1, JSON.stringify(tr))
      } else console.log('SKIP  transfers: no open branch in this database to move to')
      check('a branch manager cannot upload website leads (head office’s)', !mayUpload(mgr, 'web_leads'))
      const head: Actor = { userId: headUser.id, role: 'super_admin', branchId: null }
      await as(tx, head)
      const wl = await uploadRows(tx, head, 'web_leads', csv([
        ['Website', 'Name', 'Phone', 'Location', 'Received on', 'Send to branch'],
        ['https://bulkb.example.com/contact', 'Web One', '9888000031', '', '20-10-2026', ''],
        ['unknown-site.example.org', 'Web Two', '9888000032', 'Nowhere', '20-10-2026', ''],
        ['unknown-site.example.org', 'Web Three', '9888000033', '', '20-10-2026', 'Bulk A'],
        ['bulkb.example.com', 'Web One', '9888000031', '', '20-10-2026', ''],
      ]), false)
      const placed = (await tx.execute<{ name: string; branch: string | null; lead: boolean }>(sql`select w.name, b.code as branch, w.enquiry_id is not null as lead from web_leads w left join branches b on b.id = w.branch_id where w.name like 'Web %' order by w.name`)).rows
      check('web leads: by website to its branch, unmatched kept waiting, a named branch used, a repeat skipped', wl.created === 3 && wl.skipped === 1
        && JSON.stringify(placed) === JSON.stringify([{ name: 'Web One', branch: 'BU2', lead: true }, { name: 'Web Three', branch: 'BU1', lead: true }, { name: 'Web Two', branch: null, lead: false }]), JSON.stringify([wl, placed]))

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
