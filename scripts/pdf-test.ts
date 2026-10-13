// Server-generated PDFs from a real receipt / certificate in the DB (rolled back). Run with --conditions react-server.
import { eq, sql } from 'drizzle-orm'
import { PDFDocument } from 'pdf-lib'
import { db, pool } from '../lib/db/client'
import { branches, departments, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor } from '../lib/db/withTenant'
import { certificatePdf, receiptPdf } from '../lib/pdf'
import { getReceipt, recordPayment } from '../modules/fees/service'
import { createRegistration } from '../modules/registrations/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const mm = (pt: number) => Math.round((pt * 25.4) / 72)

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [br] = await tx.insert(branches).values({ code: 'PD1', name: 'PDF Branch – Model Town', address: 'SCO 1, Ludhiana' }).returning()
      const [u] = await tx.insert(users).values({ branchId: br.id, name: 'Acct', email: 'pdf@test.invalid', passwordHash: 'x' }).returning()
      const [dept] = await tx.select().from(departments).limit(1)
      const [cash] = await tx.select().from(lookups).where(eq(lookups.value, 'Cash'))
      const acct: Actor = { userId: u.id, role: 'accountant', branchId: br.id }
      await applyTenant(tx, { ...acct, role: 'counselor' })
      const reg = await createRegistration(tx, { ...acct, role: 'counselor' }, { person: { firstName: 'Pdf', lastName: 'Student', phone: '9899900001' }, departmentId: dept.id, totalFee: 2500000, enrollmentDate: '2026-10-01' })
      await tx.execute(sql`reset role`); await applyTenant(tx, acct)
      const pay = await recordPayment(tx, { ...acct, role: 'counselor' }, { registrationId: reg.id, amount: 1000050, modeId: cash.id, nextInstallmentDate: '2026-11-01', nextInstallmentAmount: 1499950 })
      const view = await getReceipt(tx, acct, pay.receipt.receiptNo)

      const bytes = await receiptPdf(view, 'https://example.test/verify/receipt/x')
      check('receipt PDF is a valid PDF', Buffer.from(bytes.subarray(0, 5)).toString() === '%PDF-')
      const doc = await PDFDocument.load(bytes)
      const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()]
      check('receipt is one A5-landscape page', doc.getPageCount() === 1 && mm(w) === 210 && mm(h) === 148, `${mm(w)}x${mm(h)}mm`)
      check('receipt PDF carries its number as the title', doc.getTitle() === `Receipt ${view.receiptNo}`)

      const cert = await certificatePdf({ name: 'Pdf Student', course: 'CSE-IT', branch: br.name, certNo: 'CERT-X-1', issuedAt: new Date().toISOString(), revoked: true, department: 'Computer', joined: '2026-01-05', ended: '2026-06-30', durationWeeks: 24, hours: 240, modules: ['HTML', 'React'], }, 'ab'.repeat(32), 'https://example.test/verify/abab')
      const cd = await PDFDocument.load(cert)
      check('certificate is one A4-landscape page', cd.getPageCount() === 1 && mm(cd.getPage(0).getWidth()) === 297 && mm(cd.getPage(0).getHeight()) === 210)
      let threw = false
      try { await certificatePdf({ name: 'नाम 名前 ₹', course: '—', branch: 'x', certNo: 'c', issuedAt: new Date().toISOString(), revoked: false, department: 'Computer', joined: '2026-01-05', ended: '2026-06-30', durationWeeks: 24, hours: 240, modules: ['HTML', 'React'], }, '00'.repeat(32), 'u') } catch { threw = true }
      check('characters the PDF fonts cannot draw never crash generation', !threw)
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
