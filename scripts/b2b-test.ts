// B2B partners against the real DB, in ONE rolled-back transaction: onboarding with a login, the partner's leads (form
// and duplicates), the B2B inbox (to a branch; someone already a lead earns nothing), commission on what students pay
// (fixed % per lead), expected income, payouts bringing the due to 0 and the next installment raising it again, and
// that nobody sees what is not theirs.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { eq } from 'drizzle-orm'
import { verifyPassword } from '../lib/auth/password'
import { addPartnerLead, createPartner, feeSheetFile, listB2bLeads, listPartners, openReferForm, partnerFigures, partnerOf, partnerPortal, placeB2bLead, recordPayout, refCodeFor, rejectB2bLead, removeFeeSheet, saveFeeSheet, sendReferLead, sendReferRegistration, updatePartner } from '../modules/b2b/service'
import { zip } from '../lib/export/formats'
import { can, DEFAULT_ROLES } from '../lib/auth/permissions'
import { enquiries, userRoles as userRolesT } from '../lib/db/schema'
import { createEnquiry } from '../modules/enquiries/service'
import { createRegistration } from '../modules/registrations/service'
import { recordPayment } from '../modules/fees/service'
import { uploadRows } from '../modules/import/bulk'
import { readCsv } from '../lib/import/workbook'
import { EXPORTS } from '../modules/exports/lists'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? ''); check(name, !match || match.test(msg), match ? msg.slice(0, 120) : '') }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
/** As the server's own connection (withSystem): the app role, head office context. */
const owner = async (tx: Tx) => { await tx.execute(sql`reset role`); await tx.execute(sql`set local role techcadd_app`); await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`) }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'BB1', name: 'B2B Branch A', status: 'active' }).returning()
      const mk = async (email: string, branchId: string | null) => (await tx.insert(users).values({ branchId, name: email, email, passwordHash: 'x' }).returning())[0]
      const head: Actor = { userId: (await mk('b2b-head@test.invalid', null)).id, role: 'super_admin', branchId: null }
      const counselor: Actor = { userId: (await mk('b2b-c@test.invalid', a.id)).id, role: 'counselor', branchId: a.id }
      const mgr: Actor = { userId: (await mk('b2b-m@test.invalid', a.id)).id, role: 'branch_manager', branchId: a.id }
      const [dept] = await tx.select().from(departments).limit(1)
      const [cash] = await tx.select().from(lookups).where(sql`kind = 'payment_mode' and value ilike 'cash%'`).limit(1)
      await tx.execute(sql`insert into app_config (key, config) values ('b2b', '{"defaultPct": 20}'::jsonb) on conflict (key) do update set config = excluded.config`)
      await owner(tx) // the services run on the server's own connection

      // ---- onboarding
      const made = await createPartner(head, { businessName: 'Bright Future Coaching', contactPerson: 'Anil Kumar', phone: '9811100001', email: 'Bright@Test.invalid', city: 'Ludhiana', commissionPct: '' }, tx)
      const [login] = await tx.select().from(users).where(eq(users.email, 'bright@test.invalid'))
      const roles = (await tx.execute<{ role: string }>(sql`select role from user_roles where user_id = ${login.id}`)).rows.map((r) => r.role)
      check('onboarded: a login (e-mail lower-cased, no branch, must change password) with the partner role; the password shown works', !!login && login.branchId === null && login.mustChangePassword && roles.join() === 'b2b_partner' && await verifyPassword(login.passwordHash, made.password))
      await throws(tx, 'the same e-mail twice is refused', () => createPartner(head, { businessName: 'XYZ Co', contactPerson: 'Y Z', phone: '9811100002', email: 'bright@test.invalid', commissionPct: '' }, tx), /already has a login/)
      await throws(tx, 'a branch manager cannot onboard partners (head office’s by default)', () => createPartner(mgr, { businessName: 'X', contactPerson: 'Y Z', phone: '9811100002', email: 'x@test.invalid', commissionPct: '' }, tx), /Forbidden/)
      const partner = (await partnerOf(login.id, tx))!
      const other = await createPartner(head, { businessName: 'Other Agency', contactPerson: 'Other Person', phone: '9811100003', email: 'other@test.invalid', commissionPct: 10 }, tx)

      // ---- leads from the partner
      check('a lead from the form, at the default 20%', await addPartnerLead(tx, partner, { name: 'Riya Sharma', phone: '+91 98222 00001', course: 'AutoCAD', location: 'Ludhiana' }) === 'created')
      check('the same phone again: skipped', await addPartnerLead(tx, partner, { name: 'Riya S', phone: '9822200001' }) === 'skipped')
      await throws(tx, 'a bad phone is refused', () => addPartnerLead(tx, partner, { name: 'Bad Number', phone: '12345' }), /10-digit/)
      await addPartnerLead(tx, partner, { name: 'Aman Verma', phone: '9822200002' })
      await addPartnerLead(tx, partner, { name: 'Spam Lead', phone: '9822200003' })
      // the % is fixed when the lead arrives: a later change does not touch it
      await updatePartner(head, partner.id, { businessName: partner.businessName, contactPerson: partner.contactPerson, phone: partner.phone, email: partner.email, commissionPct: 25 }, tx)
      await addPartnerLead(tx, (await partnerOf(login.id, tx))!, { name: 'Late Lead', phone: '9822200004' })
      const pcts = (await tx.execute<{ name: string; pct: string }>(sql`select name, commission_pct::text as pct from b2b_leads where partner_id = ${partner.id} order by created_at`)).rows
      check('each lead keeps the % of the day it came (20, 20, 20, then 25)', pcts.map((r) => Number(r.pct)).join() === '20,20,20,25', JSON.stringify(pcts))

      // ---- someone the branch already had: linked, no commission
      await as(tx, counselor)
      await createEnquiry(tx, counselor, { person: { firstName: 'Aman', lastName: 'Verma', phone: '9822200002' }, departmentId: dept.id }, { quiet: true })
      await owner(tx)
      const leads = (await tx.execute<{ id: string; name: string }>(sql`select id, name from b2b_leads where partner_id = ${partner.id}`)).rows
      const idOf = (n: string) => leads.find((l) => l.name === n)!.id
      const placed = await placeB2bLead(head, idOf('Riya Sharma'), a.id, tx)
      const enq = await tx.execute<{ id: string; partner: string; pct: string; source: string }>(sql`select e.id, e.b2b_partner_id as partner, e.b2b_pct::text as pct, l.value as source from enquiries e left join lookups l on l.id = e.source_id where e.enquiry_no = ${placed.enquiryNo}`)
      const e1 = enq.rows[0]
      check('sent to a branch: a lead there with source B2B, the partner and the 20%', !placed.existing && e1.partner === partner.id && Number(e1.pct) === 20 && e1.source === 'B2B', JSON.stringify(e1))
      await throws(tx, 'the same lead cannot be sent twice', () => placeB2bLead(head, idOf('Riya Sharma'), a.id, tx), /already sent/)
      const ex = await placeB2bLead(head, idOf('Aman Verma'), a.id, tx)
      const aman = (await tx.execute<{ partner: string | null; why: string | null }>(sql`select e.b2b_partner_id as partner, l.rejected_reason as why from b2b_leads l join enquiries e on e.id = l.enquiry_id where l.id = ${idOf('Aman Verma')}`)).rows[0]
      check('already a lead of the branch: linked, marked, and no commission', ex.existing && aman.partner === null && /no commission/.test(aman.why ?? ''), JSON.stringify(aman))
      await rejectB2bLead(head, idOf('Spam Lead'), 'Wrong number', tx)

      // ---- the student registers and pays: commission on what is paid
      await as(tx, counselor)
      const reg = await createRegistration(tx, counselor, { enquiryId: e1.id, departmentId: dept.id, totalFee: 1000000, enrollmentDate: '2026-10-01' } as never, { quiet: true })
      await recordPayment(tx, counselor, { registrationId: reg.id, amount: 100000, modeId: cash.id, nextInstallmentDate: '2026-12-01', nextInstallmentAmount: 900000 })
      await owner(tx)
      let f = (await partnerFigures(tx, partner.id)).get(partner.id)!
      check('₹1,000 paid of ₹10,000 at 20%: earned ₹200, expected ₹1,800, due ₹200', f.registered === 1 && f.collected === 100000 && f.earned === 20000 && f.expected === 180000 && f.due === 20000 && f.fees === 1000000, JSON.stringify(f))
      check('the counts: 4 leads, 2 not taken (turned down, already a lead), 1 registered, 1 waiting', f.leads === 4 && f.lost === 2 && f.registered === 1 && f.waiting === 1, JSON.stringify(f))

      // ---- payout: due to 0; the next installment raises it again
      await throws(tx, 'a branch manager cannot record payouts', () => recordPayout(mgr, { partnerId: partner.id, amount: 200, forMonth: '2026-10', paidOn: '2026-10-31' }, null, tx), /Forbidden/)
      await recordPayout(head, { partnerId: partner.id, amount: 200, forMonth: '2026-10', paidOn: '2026-10-31', mode: 'UPI', txnRef: 'UTR123' }, { fileName: 'slip.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1.4 test') }, tx)
      f = (await partnerFigures(tx, partner.id)).get(partner.id)!
      check('after the payout: paid out ₹200, due ₹0', f.paidOut === 20000 && f.due === 0, JSON.stringify(f))
      await as(tx, counselor)
      await recordPayment(tx, counselor, { registrationId: reg.id, amount: 200000, modeId: cash.id, nextInstallmentDate: '2026-12-15', nextInstallmentAmount: 700000 })
      await owner(tx)
      f = (await partnerFigures(tx, partner.id)).get(partner.id)!
      check('the next installment (₹2,000): earned ₹600, due ₹400, expected ₹1,400', f.earned === 60000 && f.due === 40000 && f.expected === 140000, JSON.stringify(f))

      // ---- the portal: only their own
      const mine = (await partnerPortal(login.id, tx))!
      check('the partner portal: their leads, students (fees and income) and payouts', mine.leads.length === 4 && mine.students.length === 1 && mine.students[0].earned === 60000 && mine.students[0].pending === 700000 && mine.payouts.length === 1 && mine.months.some((m) => m.earned === 60000))
      const otherLogin = (await tx.select().from(users).where(eq(users.email, 'other@test.invalid')))[0]
      const theirs = (await partnerPortal(otherLogin.id, tx))!
      check('another partner sees none of it', theirs.leads.length === 0 && theirs.students.length === 0 && theirs.payouts.length === 0 && theirs.partner.pct === 10)
      // ---- staff: only with the B2B ticks
      await as(tx, counselor)
      check('staff without the B2B ticks see no partners (database)', (await tx.execute(sql`select 1 from b2b_partners`)).rows.length === 0)
      await as(tx, head)
      const list = await listPartners(tx, head, tx)
      check('head office sees the partners with their figures', list.find((p) => p.id === partner.id)?.figures.due === 40000 && list.some((p) => p.id === other.id))
      // ---- staff upload leads for a partner, and the downloads
      const sheet = readCsv([
        'Partner *,Name *,Phone *,Course interested in',
        'Bright Future Coaching,Neha Gupta,9822200010,AutoCAD',
        'bright@test.invalid,Karan Mehta,9822200011,',
        'No Such Partner,X Y,9822200012,',
        'Bright Future Coaching,Riya again,9822200001,',
      ].join('\n'))
      await as(tx, head)
      const up = await uploadRows(tx, head, 'b2b_leads', sheet, false)
      check('bulk upload of B2B leads: by business name or login e-mail, a repeat phone skipped, an unknown partner reported', up.created === 2 && up.skipped === 1 && up.rejects.length === 1 && /No Such Partner/.test(up.rejects[0].reason), JSON.stringify(up))
      // someone holding only the B2B ticks (not head office) may upload too
      const b2bMgr: Actor = { userId: mgr.userId, role: 'branch_manager', branchId: a.id, perms: ['b2b:read', 'b2b:import', 'b2b:export'] }
      await owner(tx)
      await tx.execute(sql`insert into roles (key, name, kind, permissions) values ('b2b_test_mgr', 'B2B test manager', 'staff', array['b2b:read', 'b2b:import', 'b2b:export']) on conflict (key) do nothing`)
      await tx.execute(sql`insert into user_roles (user_id, role) values (${mgr.userId}, 'b2b_test_mgr') on conflict do nothing`)
      await as(tx, b2bMgr)
      const up2 = await uploadRows(tx, b2bMgr, 'b2b_leads', readCsv(['Partner,Name,Phone', 'Bright Future Coaching,Ishaan Rao,9822200013'].join('\n')), false)
      check('a B2B manager (only the B2B ticks) uploads too (database lets them in)', up2.created === 1, JSON.stringify(up2))
      await as(tx, head)
      const xl = await EXPORTS['b2b-leads'].rows(tx, head, { f: { state: 'all' } })
      const xp = await EXPORTS['b2b-partners'].rows(tx, head, {})
      const xo = await EXPORTS['b2b-payouts'].rows(tx, head, {})
      check('downloads: the leads (16 columns each), the partners, the payouts', xl.every((r) => r.length === 16) && xp.some((r) => r[0] === 'Bright Future Coaching' && r[3] === 'bright@test.invalid') /* figures: on the server's own connection, which does not see this test's rows */ && xo.length === 1 && xo[0][3] === 20000, JSON.stringify([xl.length, xo[0]]))
      await owner(tx)

      // ---- the B2B Manager role: one person (of any branch) runs B2B for every branch, not head office
      const [bOther] = await tx.insert(branches).values({ code: 'BB2', name: 'B2B Branch B', status: 'active' }).returning()
      const ramUser = await mk('b2b-ram@test.invalid', bOther.id)
      await tx.insert(userRolesT).values({ userId: ramUser.id, role: 'b2b_manager' })
      const ram: Actor = { userId: ramUser.id, role: 'b2b_manager', branchId: bOther.id, perms: DEFAULT_ROLES.find((r) => r.key === 'b2b_manager')!.perms }
      check('the B2B Manager role exists in the database with every B2B tick', (await tx.execute<{ n: number }>(sql`select array_length(permissions, 1) as n from roles where key = 'b2b_manager'`)).rows[0]?.n === 10)
      check('…and no other area’s money or students', !can(ram, 'read', 'registration') && !can(ram, 'read', 'fee') && !can(ram, 'read', 'expense') && can(ram, 'commission', 'b2b'))
      await owner(tx)
      const ramMade = await createPartner(ram, { businessName: 'Ram Onboarded Agency', contactPerson: 'Ravi Singh', phone: '9811100009', email: 'ram-partner@test.invalid', commissionPct: 15 }, tx)
      check('the B2B Manager onboards a partner (login made, password shown once)', !!ramMade.password)
      const ramLogin = (await tx.select().from(users).where(eq(users.email, 'ram-partner@test.invalid')))[0]
      const ramPartner = (await partnerOf(ramLogin.id, tx))!
      await addPartnerLead(tx, ramPartner, { name: 'Kabir Ram Lead', phone: '9822200019' })
      const waitingForRam = await listB2bLeads(tx, ram, { state: 'waiting' }, tx)
      const kabir = waitingForRam.find((l) => l.name === 'Kabir Ram Lead')
      check('…sees the B2B inbox of every partner', !!kabir)
      await placeB2bLead(ram, kabir!.id, a.id, tx)
      const [ramEnq] = await tx.select().from(enquiries).where(eq(enquiries.b2bPartnerId, ramPartner.id))
      check("…and sends a lead to another branch than their own (it becomes a lead there)", ramEnq?.branchId === a.id)
      await as(tx, ram)
      check('…and the partner list opens for them (database lets them in)', (await listPartners(tx, ram, tx)).some((x) => x.businessName === 'Ram Onboarded Agency'))

      // ---- the partner's own links (lead form, registration form) and QR codes
      await owner(tx)
      const me = (await partnerOf(login.id, tx))!
      check('every partner has a link code', /^[a-z0-9]{10}$/.test(me.refCode))
      const form = await openReferForm(me.refCode, tx)
      check('the link opens with the partner’s name, the courses and the occupation types', form.ok && form.partner === me.businessName && form.occupationTypes.length > 0)
      check('a made-up code does not open', !(await openReferForm('nosuchcode99', tx)).ok)
      check('the lead form: a lead of the partner, from the link', await sendReferLead(me.refCode, { name: 'Link Lead', phone: '9822200031', course: 'AutoCAD' }, tx) === 'created')
      const [viaLink] = (await tx.execute<{ via: string; kind: string; pct: string }>(sql`select via, kind, commission_pct::text as pct from b2b_leads where partner_id = ${me.id} and phone_norm like '%9822200031'`)).rows
      check('…marked as from the link, kind lead, at the partner’s %', viaLink?.via === 'link' && viaLink.kind === 'lead' && Number(viaLink.pct) === 25)
      const [occ] = await tx.select().from(lookups).where(sql`kind = 'occupation_type'`).limit(1)
      const regForm = { firstName: 'Simran', lastName: 'Kaur', phone: '9822200032', email: 'simran@test.invalid', dob: '2004-05-06', gender: 'female', fatherName: 'Harpal Singh', motherName: 'Jaspreet Kaur',
        guardianPhone: '9822200033', address: 'Model Town, Jalandhar', aadhaarNo: '', occupationTypeId: occ.id, qualification: 'B.Tech', schoolOrCollege: 'GNDU', course: 'AutoCAD', location: 'Jalandhar' }
      await throws(tx, 'the registration form needs the course', () => sendReferRegistration(me.refCode, { ...regForm, course: '' }, tx), /course/)
      await sendReferRegistration(me.refCode, regForm, tx)
      await throws(tx, 'the same student twice is refused', () => sendReferRegistration(me.refCode, regForm, tx), /already sent/)
      const inbox = await listB2bLeads(tx, head, { state: 'waiting' }, tx)
      const simran = inbox.find((l) => l.name === 'Simran Kaur')
      check('the registration form arrives in the B2B inbox as a registration with its details', simran?.kind === 'registration' && simran.details?.fatherName === 'Harpal Singh' && simran.course === 'AutoCAD')
      const sp = await placeB2bLead(head, simran!.id, a.id, tx)
      const filled = (await tx.execute<{ id: string; dob: string; father_name: string; address: string; occ: string | null; partner: string }>(sql`
        select e.id, p.dob::text as dob, p.father_name, p.address, e.b2b_partner_id as partner, (select o.qualification from person_occupations o where o.person_id = p.id limit 1) as occ
        from enquiries e join persons p on p.id = e.person_id where e.enquiry_no = ${sp.enquiryNo}`)).rows[0]
      check('sent to a branch: a lead of the partner whose student has the form’s details (Register opens filled in)', filled?.dob === '2004-05-06' && filled.father_name === 'Harpal Singh' && filled.occ === 'B.Tech' && filled.partner === me.id)
      // a partner sees only their own QR codes; staff any partner's
      const ownQr = await refCodeFor({ actor: { userId: login.id, role: 'b2b_partner', branchId: null }, partnerId: me.id }, (await partnerOf((await tx.select().from(users).where(eq(users.email, 'other@test.invalid')))[0].id, tx))!.id, tx)
      check('a partner asking for another partner’s QR gets their own', ownQr?.code === me.refCode)

      // ---- fee sheets
      await throws(tx, 'a fee sheet must be a PDF or a Word file', () => saveFeeSheet(head, me.id, { name: 'fees.txt', bytes: Buffer.from('hello') }, tx), /PDF/)
      await throws(tx, 'a branch manager cannot give a fee sheet', () => saveFeeSheet(mgr, me.id, { name: 'fees.pdf', bytes: Buffer.from('%PDF-1.4 x') }, tx), /Forbidden/)
      await saveFeeSheet(head, me.id, { name: 'fees.pdf', bytes: Buffer.from('%PDF-1.4 x') }, tx)
      const docx = zip([{ name: 'word/document.xml', data: Buffer.from('<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Course</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Fee</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>AutoCAD</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>15000</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>') }])
      await saveFeeSheet(head, me.id, { name: 'fees.docx', bytes: docx }, tx)
      const portal = (await partnerPortal(login.id, tx))!
      check('a Word fee sheet replaces the PDF; the portal shows its table', portal.feeSheet?.name === 'fees.docx' && portal.feeSheet.blocks?.[0]?.t === 'table' && portal.partner.refCode === me.refCode)
      const asPartner = { actor: { userId: login.id, role: 'b2b_partner', branchId: null } as Actor, partnerId: me.id }
      check('the partner gets their own fee sheet file', !!(await feeSheetFile(asPartner, me.id, tx)))
      const otherPartnerId = (await tx.execute<{ id: string }>(sql`select id from b2b_partners where lower(email) = 'other@test.invalid'`)).rows[0].id
      check('…never another partner’s', (await feeSheetFile(asPartner, otherPartnerId, tx)) === null)
      await removeFeeSheet(head, me.id, tx)
      check('the fee sheet removed: the portal shows none', (await partnerPortal(login.id, tx))!.feeSheet === null)

      // switching a partner off closes their login
      await owner(tx)
      await updatePartner(head, partner.id, { businessName: partner.businessName, contactPerson: partner.contactPerson, phone: partner.phone, email: partner.email, commissionPct: 25, isActive: false }, tx)
      check('a partner switched off: their login is off and the portal is closed', !(await tx.select().from(users).where(eq(users.id, login.id)))[0].isActive && (await partnerOf(login.id, tx)) === null)
      check('…and their links stop working', !(await openReferForm(me.refCode, tx)).ok)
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
