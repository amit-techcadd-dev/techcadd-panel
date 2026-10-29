// How long the slow list pages' data takes at live size, against the local DB in ONE rolled-back transaction:
// the local rows are copied until there are about as many as live (registrations, fee ledger, enquiries, calls,
// attendance, installments), then each page's data functions are timed for head office acting in one branch.
//   pnpm exec dotenv -e .env.local -- tsx --conditions react-server scripts/perf-check.ts [times]
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { certificateDesk } from '../modules/certificates/documents'
import { certificatePage } from '../modules/certificates/service'
import { listCallsPage, listEnquiries, visitSummary } from '../modules/enquiries/service'
import { duesByMonth, listFeesPage } from '../modules/fees/service'
import { listRegistrations } from '../modules/registrations/service'
import { summaries } from '../modules/reports/service'
import { todayIST } from '../modules/fees/plan'

class Rollback extends Error {}
const TIMES = Number(process.argv[2] ?? 30)

/** Copies every row of `table` `times` times with new ids; `set` gives SQL for columns to change (i = the copy number). */
async function clone(tx: Tx, table: string, times: number, set: Record<string, string>, extra = '') {
  const cols = (await tx.execute<{ c: string }>(sql`select column_name as c from information_schema.columns
    where table_schema = 'public' and table_name = ${table} and is_generated = 'NEVER' and identity_generation is null order by ordinal_position`)).rows.map((r) => r.c)
  const list = cols.map((c) => `"${c}"`).join(', ')
  const vals = cols.map((c) => (c === 'id' ? 'gen_random_uuid()' : set[c] ?? `t."${c}"`)).join(', ')
  await tx.execute(sql.raw(`insert into ${table} (${list}) select ${vals} from ${table} t, generate_series(1, ${times}) i ${extra}`))
}

async function time<T>(label: string, fn: () => Promise<T>) {
  const t = performance.now()
  await fn()
  console.log(`${String(Math.round(performance.now() - t)).padStart(6)} ms  ${label}`)
}

async function main() {
  try {
    await db.transaction(async (tx) => {
      // registrations: copies keep their person; numbers made unique; the fee ledger, attendance and installments follow
      await tx.execute(sql`create temp table reg_map (old uuid, new uuid, i int) on commit drop`)
      await tx.execute(sql`alter table registrations disable trigger user`)
      await tx.execute(sql.raw(`insert into reg_map select r.id, gen_random_uuid(), i from registrations r, generate_series(1, ${TIMES}) i`))
      const cols = (await tx.execute<{ c: string }>(sql`select column_name as c from information_schema.columns
        where table_schema = 'public' and table_name = 'registrations' and is_generated = 'NEVER' and identity_generation is null`)).rows.map((r) => r.c)
      // each copied student is a person of their own (as live), with the original's details
      await tx.execute(sql`alter table reg_map add column person uuid`)
      await tx.execute(sql`update reg_map set person = gen_random_uuid()`)
      const pcols = (await tx.execute<{ c: string }>(sql`select column_name as c from information_schema.columns
        where table_schema = 'public' and table_name = 'persons' and is_generated = 'NEVER' and identity_generation is null`)).rows.map((r) => r.c)
      const pset: Record<string, string> = { id: 'm.person', user_id: 'null', phone: "'6' || lpad((row_number() over ())::text, 9, '0')", phone_norm: "'6' || lpad((row_number() over ())::text, 9, '0')", email: 'null', aadhaar_no: 'null' }
      await tx.execute(sql`alter table persons disable trigger user`)
      await tx.execute(sql.raw(`insert into persons (${pcols.map((c) => `"${c}"`).join(', ')}) select ${pcols.map((c) => pset[c] ?? `p."${c}"`).join(', ')} from reg_map m join registrations r on r.id = m.old join persons p on p.id = r.person_id`))
      await tx.execute(sql`alter table persons enable trigger user`)
      const set: Record<string, string> = { person_id: 'm.person', id: 'm.new', reg_no: `t.reg_no || '-p' || m.i`, legacy_reg_no: `case when t.legacy_reg_no is null then null else t.legacy_reg_no || '-p' || m.i end`, enquiry_id: 'null' }
      await tx.execute(sql.raw(`insert into registrations (${cols.map((c) => `"${c}"`).join(', ')}) select ${cols.map((c) => set[c] ?? `t."${c}"`).join(', ')} from registrations t join reg_map m on m.old = t.id`))
      await tx.execute(sql`alter table registrations enable trigger user`)
      for (const t of ['fee_ledger', 'attendance', 'installments']) {
        const cs = (await tx.execute<{ c: string }>(sql`select column_name as c from information_schema.columns
          where table_schema = 'public' and table_name = ${t} and is_generated = 'NEVER' and identity_generation is null`)).rows.map((r) => r.c)
        await tx.execute(sql.raw(`alter table ${t} disable trigger user`))
        await tx.execute(sql.raw(`insert into ${t} (${cs.map((c) => `"${c}"`).join(', ')}) select ${cs.map((c) => (c === 'id' ? 'gen_random_uuid()' : c === 'registration_id' ? 'm.new' : `t."${c}"`)).join(', ')} from ${t} t join reg_map m on m.old = t.registration_id`))
        await tx.execute(sql.raw(`alter table ${t} enable trigger user`))
      }
      await tx.execute(sql`alter table enquiries disable trigger user`)
      await clone(tx, 'enquiries', TIMES, { enquiry_no: "t.enquiry_no || '-p' || i", legacy_ref: "case when t.legacy_ref is null then null else t.legacy_ref || '-p' || i end" })
      await tx.execute(sql`alter table enquiries enable trigger user`)
      await tx.execute(sql`alter table calls disable trigger user`)
      await clone(tx, 'calls', TIMES * 5, { enquiry_id: 'null' })
      await tx.execute(sql`alter table calls enable trigger user`)
      // as live: most students have their certificate (request approved, certificate issued)
      await tx.execute(sql`alter table certificate_requests disable trigger user`)
      await tx.execute(sql`alter table certificates disable trigger user`)
      await tx.execute(sql`insert into certificate_requests (id, branch_id, registration_id, status, requested_at, fee_cleared_at, decided_at)
        select gen_random_uuid(), r.branch_id, r.id, 'approved', now(), now(), now() from registrations r
        where random() < 0.8 and not exists (select 1 from certificate_requests q where q.registration_id = r.id)`)
      await tx.execute(sql`insert into certificates (id, cert_no, branch_id, registration_id, request_id, issued_at, verification_hash)
        select gen_random_uuid(), 'PERF-' || q.id, q.branch_id, q.registration_id, q.id, now(), md5(q.id::text) || md5(q.registration_id::text)
        from certificate_requests q where q.status = 'approved' and not exists (select 1 from certificates c where c.registration_id = q.registration_id)`)
      await tx.execute(sql`alter table certificate_requests enable trigger user`)
      await tx.execute(sql`alter table certificates enable trigger user`)
      await tx.execute(sql`analyze`)
      const n = async (t: string) => (await tx.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${t}`))).rows[0].n
      console.log(`rows: persons ${await n('persons')}, registrations ${await n('registrations')}, fee_ledger ${await n('fee_ledger')}, enquiries ${await n('enquiries')}, calls ${await n('calls')}, attendance ${await n('attendance')}, certificates ${await n('certificates')}\n`)

      // head office acting in the branch with the most students
      const [b] = (await tx.execute<{ id: string }>(sql`select branch_id as id from registrations group by branch_id order by count(*) desc limit 1`)).rows
      const [u] = (await tx.execute<{ id: string }>(sql`select id from users limit 1`)).rows
      // EXPLAIN=1: the plan of every query over 300 ms
      if (process.env.EXPLAIN) {
        const exec = tx.execute.bind(tx)
        ;(tx as unknown as { execute: typeof tx.execute }).execute = (async (q: Parameters<typeof tx.execute>[0]) => {
          const t = performance.now()
          const res = await exec(q)
          const ms = performance.now() - t
          if (ms > 300) {
            const plan = await exec(sql`explain (analyze, buffers off) ${q}`)
            console.log(`\n### ${Math.round(ms)} ms\n` + (plan.rows as { 'QUERY PLAN': string }[]).map((r) => r['QUERY PLAN']).join('\n').slice(0, 6000))
          }
          return res
        }) as typeof tx.execute
      }
      for (const branchId of [b.id, null]) {
        const actor: Actor = { userId: u.id, role: 'super_admin', branchId }
        await applyTenant(tx, actor)
        if (process.env.NO_NESTLOOP) await tx.execute(sql`set local enable_nestloop = off`)
        console.log(branchId ? '-- one branch' : '-- all branches')
        const today = todayIST()
        await time('summaries', () => summaries(tx, actor))
        await time('certificateDesk requests', () => certificateDesk(tx, actor, { list: 'requests', today, branchId }))
        await time('certificateDesk issue', () => certificateDesk(tx, actor, { list: 'issue', today, branchId }))
        await time('certificatePage (students)', () => certificatePage(tx, actor, { limit: 25 }))
        await time('listFeesPage', () => listFeesPage(tx, actor, { limit: 25 }))
        await time('duesByMonth', () => duesByMonth(tx, actor))
        await time('listCallsPage', () => listCallsPage(tx, actor, { limit: 25 }))
        await time('listEnquiries leads', () => listEnquiries(tx, actor, { limit: 25, visited: false }))
        await time('listEnquiries enquiries', () => listEnquiries(tx, actor, { limit: 25, visited: true }))
        await time('visitSummary', () => visitSummary(tx, actor))
        await time('listRegistrations', () => listRegistrations(tx, actor, { limit: 25 }))
        await tx.execute(sql`reset role`)
      }
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); process.exitCode = 1 }
  }
  await pool.end()
}
main()
