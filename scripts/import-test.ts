// Legacy import (insti.md §11) against the real DB, in ONE rolled-back transaction.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, enquiries, installments, registrationEvents, registrations, users } from '../lib/db/schema'
import { applyTenant, type Actor } from '../lib/db/withTenant'
import { getBalance } from '../modules/fees/service'
import { importEnquiries, importRegistrations, parseCsv, parseDate, parseRupees } from '../modules/import/legacy'
import { reconcile } from '../modules/ops/reconcile'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const bad = (fn: () => unknown) => { try { fn(); return false } catch { return true } }

const ENQ = `Legacy Ref,Enquiry Date,First Name,Last Name,Phone,Source,Department,Course,Proposed Fee,Status,Follow Up Date,Not Joined Reason,Remarks
OLD-1,15-08-2026,Riya,Sharma,+91 98765 11001,Social Media,CSE-IT,,"25,000",follow_up,05-10-2026,,"Asked, twice"
OLD-2,20/08/2026,Aman,,09876511002,Direct visit,Graphic Designing,,18000,not_joined,,Will Take time to Register,
OLD-3,21-08-2026,Bad,Course,9876511003,,,AutoCAD Wizardry 9000,,new,,,
OLD-4,31-02-2026,Bad,Date,9876511004,,CSE-IT,,,new,,,
OLD-5,22-08-2026,Bad,Status,9876511005,,CSE-IT,,,joined,,,
`
const REG = `legacy_reg_no,first_name,last_name,phone,department,class_mode,enrollment_date,total_fee,paid_to_date,status,next_due_date,next_due_amount,remarks
TC/0101,Riya,Sharma,9876511001,CSE-IT,Offline,01-07-2026,"₹30,000","12,000",active,10-10-2026,9000,
TC/0087,Simran,Kaur,9876511006,Digital Marketing,Online,15-04-2026,20000,20000,completed,,,June batch
TC/0090,Hold,Me,9876511007,CAD/CAM,,01-05-2026,10000,0,on_hold,,,fees pending
TC/0091,Over,Paid,9876511008,CAD/CAM,,01-05-2026,10000,12000,active,,,
TC/0092,No,Dept,9876511009,,,01-05-2026,10000,,active,,,
,Missing,Legacy,9876511010,CAD/CAM,,01-05-2026,10000,,active,,,
`

async function main() {
  // ---- parsing ------------------------------------------------------------------------------
  const rows = parseCsv('﻿A Col,B\r\n"x, ""y""",2\r\n\r\n3,\n')
  check('CSV: BOM, quotes, escaped quotes, CRLF, blank lines, header normalisation', rows.length === 2 && rows[0].a_col === 'x, "y"' && rows[0].b === '2' && rows[1].b === '')
  check('dates: Indian and ISO formats', parseDate('05-10-2026', 'd') === '2026-10-05' && parseDate('5/1/2027', 'd') === '2027-01-05' && parseDate('2026-10-05', 'd') === '2026-10-05')
  check('dates: impossible dates refused', bad(() => parseDate('31-02-2026', 'd')) && bad(() => parseDate('2026/10/05x', 'd')))
  check('money: ₹, commas, paise', parseRupees('₹30,000', 'f') === 3000000 && parseRupees('12500.50', 'f') === 1250050 && bad(() => parseRupees('12k', 'f')))

  try {
    await db.transaction(async (tx) => {
      const [br] = await tx.insert(branches).values({ code: 'IM1', name: 'Import A' }).returning()
      const [u] = await tx.insert(users).values({ name: 'Importer', email: 'imp@test.invalid', passwordHash: 'x' }).returning()
      const actor: Actor = { userId: u.id, role: 'super_admin', branchId: br.id }
      await applyTenant(tx, actor)

      const e = await importEnquiries(tx, actor, parseCsv(ENQ))
      check('enquiries: 2 created, 3 rejected with reasons', e.created === 2 && e.rejects.length === 3, JSON.stringify(e.rejects))
      check('reject: course not in the catalog', e.rejects.some((r) => r.key === 'OLD-3' && /not in the catalog/.test(r.reason)))
      check('reject: impossible date', e.rejects.some((r) => r.key === 'OLD-4' && /real date/.test(r.reason)))
      check('reject: "joined" belongs in registrations', e.rejects.some((r) => r.key === 'OLD-5' && /registrations file/.test(r.reason)))
      const [riya] = await tx.select().from(enquiries).where(eq(enquiries.legacyRef, 'OLD-1'))
      check('enquiry keeps old ref, date, fee, follow-up status', !!riya && riya.status === 'follow_up' && riya.nextFollowUp === '2026-10-05' && riya.proposedFee === 2500000 && riya.createdAt.toISOString().startsWith('2026-08-15'))
      const [aman] = await tx.select().from(enquiries).where(eq(enquiries.legacyRef, 'OLD-2'))
      check('not joined with a reason', aman?.status === 'not_joined' && !!aman.notJoinedReasonId)

      const r = await importRegistrations(tx, actor, parseCsv(REG))
      check('registrations: 3 created, 3 rejected', r.created === 3 && r.rejects.length === 3, JSON.stringify(r.rejects))
      check('reject: paid more than the fee', r.rejects.some((x) => x.key === 'TC/0091' && /more than the total fee/.test(x.reason)))
      check('reject: department missing', r.rejects.some((x) => x.key === 'TC/0092' && /department/.test(x.reason)))
      check('reject: no legacy number', r.rejects.some((x) => /legacy_reg_no is required/.test(x.reason)))

      const [k] = await tx.select().from(registrations).where(eq(registrations.legacyRegNo, 'TC/0101'))
      check('registration keeps legacy no., gets a new REG number, dated at enrolment', !!k && k.regNo.startsWith('REG-') && k.createdAt.toISOString().startsWith('2026-07-01') && k.totalFee === 3000000)
      check('same phone as the enquiry -> same person (no duplicate student)', k.personId === riya.personId)
      const b = await getBalance(tx, k.id)
      check('opening balance: charged 30,000, paid-before 12,000 (shown as paid) -> due 18,000', b.charged === 3000000 && b.paid === 1200000 && b.balance === 1800000, JSON.stringify(b))
      const inst = await tx.select().from(installments).where(eq(installments.registrationId, k.id))
      check('next installment scheduled from the sheet', inst.length === 1 && inst[0].dueDate === '2026-10-10' && inst[0].amount === 900000)
      const [s] = await tx.select().from(registrations).where(eq(registrations.legacyRegNo, 'TC/0087'))
      check('completed student: status set, history recorded, nothing due', s.status === 'completed' && (await getBalance(tx, s.id)).balance === 0
        && (await tx.select().from(registrationEvents).where(eq(registrationEvents.registrationId, s.id))).some((ev) => ev.toStatus === 'completed' && /June batch/.test(ev.note ?? '')))
      const [h] = await tx.select().from(registrations).where(eq(registrations.legacyRegNo, 'TC/0090'))
      check('on hold via the normal transition', h.status === 'on_hold')
      const receipts = await tx.execute(sql`select count(*)::int as n from receipts where branch_id = ${br.id}`)
      check('no receipts minted for old payments', Number(receipts.rows[0].n) === 0)

      const again = await importRegistrations(tx, actor, parseCsv(REG))
      const enqAgain = await importEnquiries(tx, actor, parseCsv(ENQ))
      check('re-running skips what is already imported', again.created === 0 && again.skipped === 3 && enqAgain.created === 0 && enqAgain.skipped === 2)
      check('imported branch reconciles cleanly', (await reconcile(tx)).problems.filter((p) => p.branch === 'IM1').length === 0)
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  process.exitCode = failed ? 1 : 0
}
main()
