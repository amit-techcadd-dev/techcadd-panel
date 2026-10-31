// Settings → Data reset (head office): empties the panel of its business data in one transaction.
// Deleted: students and their records (registrations, fees, receipts, documents, attendance, certificates, internships),
// leads and calls, courses, batches, branches, every login except head office's, notifications, logs and counters.
// Kept: head-office login(s), roles, settings and templates, lists, lead and course categories, webhooks, all-branch
// API keys, and the website leads themselves (their form data), detached so they wait for a branch on Web Leads.
// Runs as the database owner (TRUNCATE ignores row-level security and row triggers, so issued certificates and
// receipts can be cleared). Either everything listed goes, or nothing does.
import { sql } from 'drizzle-orm'
import { ownerDb as db } from '@/lib/db/client' // owner: TRUNCATE / purge (see lib/db/client.ts)
import { dropCache } from '@/lib/cache'
import { log } from '@/lib/log'

const KEEP = ['users', 'user_roles', 'roles', 'settings', 'app_config', 'letter_templates', 'signature_images', 'lookups', 'lead_categories', 'expense_categories', 'departments', 'api_keys', 'webhooks', 'web_leads']
const LAST = ['users', 'branches'] // emptied by DELETE at the end (other kept tables point at them)
export const RESET_PHRASE = 'DELETE ALL DATA'

type Q = { execute: typeof db.execute }
const count = async (q: Q, t: string) => Number((await q.execute<{ n: number }>(sql.raw(`select count(*)::int as n from "${t}"`))).rows[0]?.n ?? 0)
const tables = async (q: Q) => (await q.execute<{ t: string }>(sql`select tablename as t from pg_tables where schemaname = 'public' order by 1`)).rows.map((r) => r.t)

export type ResetPreview = { remove: { table: string; rows: number }[]; keep: { table: string; rows: number }[]; webLeads: number; staff: number; headOffice: number }

const LABEL: Record<string, string> = {
  branches: 'Branches', courses: 'Courses', persons: 'People (students and lead contacts)', registrations: 'Registrations', enquiries: 'Leads (made in the panel or placed from websites)',
  calls: 'Random calls', payments: 'Payments', receipts: 'Receipts', installments: 'Installments', fee_ledger: 'Fee records', batches: 'Batches', attendance: 'Attendance marks',
  certificates: 'Certificates', certificate_requests: 'Certificate requests', internships: 'Internships', registration_documents: 'Documents', expenses: 'Expenses', expense_files: 'Expense proof files', notifications: 'Messages (reminders)', audit_logs: 'Activity log',
}
export const tableLabel = (t: string) => LABEL[t] ?? t.replace(/_/g, ' ')

export async function resetPreview(): Promise<ResetPreview> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.is_super', 'true', true)`)
    const all = await tables(tx)
    const remove = []
    for (const t of all.filter((t) => !KEEP.includes(t))) { const rows = await count(tx, t); if (rows) remove.push({ table: t, rows }) }
    const keep = []
    for (const t of KEEP.filter((t) => all.includes(t))) keep.push({ table: t, rows: await count(tx, t) })
    const [s] = (await tx.execute<{ staff: number; ho: number }>(sql`
      select count(*) filter (where id not in (select user_id from user_roles where role = 'super_admin'))::int as staff,
        count(*) filter (where id in (select user_id from user_roles where role = 'super_admin'))::int as ho from users`)).rows
    return { remove: remove.sort((a, b) => b.rows - a.rows), keep, webLeads: await count(tx, 'web_leads'), staff: Number(s.staff), headOffice: Number(s.ho) }
  })
}

/** Empties the data. The caller has checked: head office, the phrase and the password. */
export async function resetAllData(actorId: string): Promise<{ removed: number; webLeadsKept: number }> {
  let removed = 0
  const r = await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`)
    const all = await tables(tx)
    const R = all.filter((t) => !KEEP.includes(t) && !LAST.includes(t))
    for (const t of [...R, 'branches']) removed += await count(tx, t)
    removed += Number((await tx.execute<{ n: number }>(sql`select count(*)::int as n from users where id not in (select user_id from user_roles where role = 'super_admin')`)).rows[0].n)
    const supers = sql`(select user_id from user_roles where role = 'super_admin')`

    // website leads stay, as their form data, waiting for a branch
    await tx.execute(sql`update web_leads set branch_id = null, enquiry_id = null, placed_by = null, placed_at = null, matched_by = null, problem = null`)
    // what stays lets go of branches and of the logins that go
    await tx.execute(sql`update departments set requested_branch_id = null,
      requested_by = case when requested_by in ${supers} then requested_by end, decided_by = case when decided_by in ${supers} then decided_by end`)
    for (const t of ['letter_templates', 'signature_images', 'app_config']) await tx.execute(sql.raw(`update "${t}" set updated_by = null where updated_by is not null and updated_by not in (select user_id from user_roles where role = 'super_admin')`))
    await tx.execute(sql`update webhooks set created_by = null where created_by is not null and created_by not in ${supers}`)
    await tx.execute(sql`delete from settings where branch_id is not null`)
    await tx.execute(sql`delete from app_config where key like 'email@%'`) // branches' own mail servers
    await tx.execute(sql`delete from api_keys where branch_id is not null`)
    await tx.execute(sql`update api_keys set created_by = null where created_by is not null and created_by not in ${supers}`)

    // kept tables still pointing into the emptied ones (web_leads -> enquiries): the link is set aside for the TRUNCATE
    const links = (await tx.execute<{ tbl: string; name: string; def: string; target: string }>(sql`
      select c.conrelid::regclass::text as tbl, c.conname as name, pg_get_constraintdef(c.oid) as def, c.confrelid::regclass::text as target
      from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace`)).rows
      .filter((l) => !R.includes(l.tbl.replace(/"/g, '')) && R.includes(l.target.replace(/"/g, '')))
    const blocking = links.filter((l) => l.tbl.replace(/"/g, '') !== 'web_leads')
    if (blocking.length) throw new Error(`Not reset: ${blocking.map((l) => `${l.tbl} -> ${l.target}`).join(', ')} would lose data`)
    for (const l of links) await tx.execute(sql.raw(`alter table ${l.tbl} drop constraint "${l.name}"`))
    await tx.execute(sql.raw(`truncate ${R.map((t) => `"${t}"`).join(', ')}`))
    for (const l of links) await tx.execute(sql.raw(`alter table ${l.tbl} add constraint "${l.name}" ${l.def}`))

    // every login but head office's, then the branches
    await tx.execute(sql`delete from user_roles where user_id not in ${supers}`)
    await tx.execute(sql`delete from users where id not in ${supers}`)
    await tx.execute(sql`update users set branch_id = null`)
    await tx.execute(sql`delete from branches`)
    await tx.execute(sql`insert into audit_logs (user_id, action, entity, after) values (${actorId}, 'reset', 'all_data', ${JSON.stringify({ removed })}::jsonb)`)
    return { removed, webLeadsKept: await count(tx, 'web_leads') }
  })
  dropCache() // the owner's connection skips withTenant, which empties it after other writes
  log.warn('data.reset', { by: actorId, ...r })
  return r
}
