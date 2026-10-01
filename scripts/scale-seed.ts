// Loads a large synthetic institute into the PRIVATE DEV database to test performance:
// 1 branch, 3000 students/enquiries, 2500 registrations, ~3000 payments+receipts, 20 batches, 75k attendance rows.
// Bulk SQL as the table owner (bypasses services on purpose - it is only fixture data). Refuses to touch anything but localhost.
import { hash } from '@node-rs/argon2'
import pg from 'pg'

const N = Number(process.env.SCALE_N ?? 3000)

async function main() {
  const url = process.env.DATABASE_URL ?? ''
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('Refusing: DATABASE_URL must be the private dev database')
  const c = new pg.Client({ connectionString: url })
  await c.connect()
  const q = async (text: string, params: unknown[] = []) => (await c.query(text, params)).rows
  const code = 'SCL' + Date.now().toString().slice(-3)
  const [br] = await q(`insert into branches (code, name) values ($1, $2) returning id`, [code, `Scale ${code}`])
  const pw = await hash('Scale-test-pass-1')
  const [mgr] = await q(`insert into users (branch_id, name, email, password_hash) values ($1, 'Scale Manager', $2, $3) returning id`, [br.id, `manager.${code}@scale.test`, pw])
  await q(`insert into user_roles (user_id, role) values ($1, 'branch_manager')`, [mgr.id])
  const [dept] = await q(`select id from departments order by sort_order limit 1`)
  const [mode] = await q(`select id from lookups where kind = 'payment_mode' and value = 'Cash'`)
  const [src] = await q(`select id from lookups where kind = 'enquiry_source' limit 1`)
  const t0 = Date.now()

  await q(`insert into persons (branch_id, first_name, last_name, phone, phone_norm)
           select $1, 'Student', 'No' || g, '9' || lpad(g::text, 9, '0'), '9' || lpad(g::text, 9, '0') from generate_series(1, $2) g`, [br.id, N])
  await q(`insert into enquiries (enquiry_no, branch_id, person_id, source_id, department_id, proposed_fee, status, next_follow_up, created_by)
           select 'ENQ-${code}-26-' || lpad(row_number() over ()::text, 5, '0'), $1, p.id, $2, $3, 2000000,
                  (array['new','contacted','follow_up','demo','joined','not_joined','dead'])[1 + (row_number() over ())::int % 7]::enquiry_status,
                  case when (row_number() over ()) % 5 = 0 then current_date - ((row_number() over ())::int % 20) else null end, $4
           from persons p where p.branch_id = $1 order by p.phone_norm`, [br.id, src.id, dept.id, mgr.id])
  const M = Math.floor(N * 0.83)
  await q(`insert into registrations (reg_no, branch_id, person_id, department_id, enrollment_date, total_fee, created_by)
           select 'REG-2026-${code}-' || lpad(rn::text, 5, '0'), $1, id, $2, current_date - (rn % 90)::int, 2000000, $3
           from (select p.id, row_number() over (order by p.phone_norm) rn from persons p where p.branch_id = $1) x where rn <= $4`, [br.id, dept.id, mgr.id, M])
  await q(`insert into fee_ledger (branch_id, registration_id, entry_type, amount, created_by)
           select branch_id, id, 'charge', total_fee, $2 from registrations where branch_id = $1`, [br.id, mgr.id])
  // ~1 payment per registration, 40% of them settled fully
  await q(`with pay as (
             insert into payments (branch_id, registration_id, amount, mode_id, received_by)
             select branch_id, id, case when (row_number() over ()) % 5 < 2 then total_fee else 800000 end, $2, $3 from registrations where branch_id = $1 returning id, registration_id, amount, branch_id)
           insert into fee_ledger (branch_id, registration_id, entry_type, amount, ref_id, created_by)
           select branch_id, registration_id, 'payment', -amount, id, $3 from pay`, [br.id, mode.id, mgr.id])
  await q(`insert into receipts (receipt_no, branch_id, payment_id)
           select 'RCP-${code}-2026-27-' || lpad((row_number() over ())::text, 5, '0'), branch_id, id from payments where branch_id = $1`, [br.id])
  // keep the receipt counter in step, as the app would (the nightly reconciliation checks it)
  await q(`insert into number_sequences (branch_id, kind, period, last_value)
           select $1, 'RCP', '2026-27', count(*) from receipts where branch_id = $1`, [br.id])
  await q(`insert into installments (branch_id, registration_id, due_date, amount)
           select r.branch_id, r.id, current_date - ((row_number() over ())::int % 40) + 10, r.total_fee - 800000
           from registrations r join v_fee_balance b on b.registration_id = r.id where r.branch_id = $1 and b.balance > 0`, [br.id])
  // 20 batches x ~125 members x 30 sessions
  await q(`insert into batches (branch_id, name, department_id, trainer_id, capacity) select $1, 'Batch ' || g, $2, $3, 200 from generate_series(1, 20) g`, [br.id, dept.id, mgr.id])
  await q(`insert into batch_members (batch_id, registration_id, branch_id)
           select b.id, r.id, $1 from (select id, row_number() over (order by name) bn from batches where branch_id = $1) b
           join (select id, row_number() over (order by reg_no) rn from registrations where branch_id = $1) r on (r.rn - 1) % 20 + 1 = b.bn`, [br.id])
  await q(`insert into class_sessions (branch_id, batch_id, session_date)
           select $1, b.id, current_date - g from batches b, generate_series(1, 30) g where b.branch_id = $1`, [br.id])
  await q(`insert into attendance (session_id, registration_id, branch_id, present)
           select s.id, m.registration_id, $1, (hashtext(s.id::text || m.registration_id::text) % 10) <> 0
           from class_sessions s join batch_members m on m.batch_id = s.batch_id where s.branch_id = $1`, [br.id])
  const [cnt] = await q(`select (select count(*) from persons where branch_id = $1) persons, (select count(*) from registrations where branch_id = $1) regs,
                                (select count(*) from fee_ledger where branch_id = $1) ledger, (select count(*) from attendance where branch_id = $1) attendance`, [br.id])
  console.log(`[scale] branch ${code} ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`, cnt)
  console.log(`[scale] MANAGER_ID=${mgr.id} BRANCH_ID=${br.id}`)
  await c.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
