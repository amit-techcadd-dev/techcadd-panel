// Deleting a registration that has payments, against the real DB in ONE rolled-back transaction: a reason is needed;
// it is discontinued, every payment is reversed (out of v_live_payments, balance back), and it goes to the bin.
import { sql } from 'drizzle-orm'
import { ownerDb as db, pool } from '../lib/db/client'
import { branches, departments, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor } from '../lib/db/withTenant'
import { eq } from 'drizzle-orm'
import { createRegistration } from '../modules/registrations/service'
import { recordPayment } from '../modules/fees/service'
import { deleteRegistration, removeRows, restoreItem } from '../modules/ops/recycle'
import { createEnquiry } from '../modules/enquiries/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'DLR', name: 'Delete Reg Branch', status: 'active' }).returning()
      const [u] = await tx.insert(users).values({ branchId: a.id, name: 'ho', email: 'ho@delreg.test.invalid', passwordHash: 'x' }).returning()
      const [dept] = await tx.select().from(departments).limit(1)
      const [mode] = await tx.select().from(lookups).where(eq(lookups.kind, 'payment_mode')).limit(1)
      const ho: Actor = { userId: u.id, role: 'super_admin', branchId: a.id }
      await applyTenant(tx, ho)
      const r = await createRegistration(tx, ho, { person: { firstName: 'Del', phone: '9822299001' }, departmentId: dept.id, totalFee: 1000000, enrollmentDate: '2026-07-01' })
      const regId = (r as { id: string }).id
      await recordPayment(tx, ho, { registrationId: regId, amount: 300000, modeId: mode.id, nextInstallmentDate: '2026-12-31', nextInstallmentAmount: 200000 })
      await recordPayment(tx, ho, { registrationId: regId, amount: 200000, modeId: mode.id, nextInstallmentDate: '2027-01-31', nextInstallmentAmount: 500000 })
      const live = async () => Number((await tx.execute<{ n: string }>(sql`select coalesce(sum(amount),0) as n from v_live_payments where registration_id = ${regId}`)).rows[0].n)
      await tx.execute(sql`insert into certificates (cert_no, branch_id, registration_id, verification_hash) values ('DLR-TEST-1', ${a.id}, ${regId}, 'dlr-test-hash-1')`)
      check('two payments stand before', (await live()) === 500000)

      let err = ''
      await tx.execute(sql`savepoint s`)
      try { await deleteRegistration(tx, ho, regId, ' ') } catch (e) { err = (e as Error).message }
      await tx.execute(sql`rollback to savepoint s`)
      check('a reason is required', /why/i.test(err), err)

      await deleteRegistration(tx, ho, regId, 'entered twice by mistake')
      await tx.execute(sql`select set_config('app.show_deleted', 'on', true)`)
      const [reg] = (await tx.execute<{ status: string; deleted: boolean }>(sql`select status::text, deleted_at is not null as deleted from registrations where id = ${regId}`)).rows
      check('discontinued', reg.status === 'discontinued', reg.status)
      check('in the Recycle Bin', reg.deleted)
      check('no payment stands any more', (await live()) === 0)
      const [rev] = (await tx.execute<{ n: number; reason: string }>(sql`select count(*)::int as n, max(reason) as reason from payment_reversals where registration_id = ${regId}`)).rows
      check('both payments reversed with the reason', rev.n === 2 && rev.reason.includes('entered twice'), JSON.stringify(rev))
      const [ev] = (await tx.execute<{ note: string }>(sql`select note from registration_events where registration_id = ${regId} and to_status = 'discontinued'`)).rows
      const [cert] = (await tx.execute<{ is_revoked: boolean; revoked_reason: string }>(sql`select is_revoked, revoked_reason from certificates where registration_id = ${regId}`)).rows
      check('its certificate is revoked with the reason', cert.is_revoked && cert.revoked_reason.includes('entered twice'))
      check('the discontinue carries the reason', !!ev?.note.includes('entered twice'))
      // removed for good (the 30-day clean-up / Delete for good): the payments and all go with it
      await tx.execute(sql`reset role`)
      await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true), set_config('app.purging', 'on', true)`)
      await removeRows(tx, 'registrations', [regId], 0, ['audit_logs'])
      const [left] = (await tx.execute<{ r: number; p: number; l: number; v: number }>(sql`select (select count(*)::int from registrations where id = ${regId}) as r,
        (select count(*)::int from payments where registration_id = ${regId}) as p, (select count(*)::int from fee_ledger where registration_id = ${regId}) as l,
        (select count(*)::int from payment_reversals where registration_id = ${regId}) + (select count(*)::int from certificates where registration_id = ${regId}) as v`)).rows
      check('deleted for good with its payments, receipts and fee entries', left.r + left.p + left.l + left.v === 0, JSON.stringify(left))

      // an enquiry is Joined only while its registration stands (ENQ-MOH-26-0041: deleted, but left Joined)
      await tx.execute(sql`reset role`)
      await applyTenant(tx, ho)
      const status = async (id: string) => (await tx.execute<{ s: string }>(sql`select status::text as s from enquiries where id = ${id}`)).rows[0].s
      const e = await createEnquiry(tx, ho, { person: { firstName: 'Joined', lastName: 'Test', phone: '9822299002' }, departmentId: dept.id, proposedFee: 500000 })
      const reg2 = await createRegistration(tx, ho, { enquiryId: e.enquiry.id, enrollmentDate: '2026-07-01' })
      check('registered: the enquiry is Joined', (await status(e.enquiry.id)) === 'joined')
      await deleteRegistration(tx, ho, (reg2 as { id: string }).id, 'student did not come')
      check('registration deleted: the enquiry is no longer Joined (back to New)', (await status(e.enquiry.id)) === 'new', await status(e.enquiry.id))
      const [hist] = (await tx.execute<{ note: string }>(sql`select note from enquiry_events where enquiry_id = ${e.enquiry.id} and from_status = 'joined' order by at desc limit 1`)).rows
      check('…with a note in its history saying why', !!hist?.note.includes('deleted') && hist.note.includes('did not come'), hist?.note)
      await restoreItem(tx, ho, 'registration', (reg2 as { id: string }).id)
      check('restored from the Recycle Bin: Joined again', (await status(e.enquiry.id)) === 'joined')
      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  await pool.end()
  console.log(failed ? `${failed} FAILED` : 'all passed')
  process.exit(failed ? 1 : 0)
}
main()
