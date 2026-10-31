// The Recycle Bin for records that are removed outright (requests, tickets, templates, documents, tests…). Before the
// row goes it is copied, whole, into recycle_archive with its own child rows; restoring puts the same rows back (same
// ids), parent first. Copies older than 30 days are removed by the daily purge, or by head office at once.
// Copying runs as the person (they can only copy what they can see); putting back and removing for good run on the
// owner connection, after the checks here.
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { ownerDb } from '@/lib/db/client'
import type { Actor, Tx } from '@/lib/db/withTenant'

export const ARCHIVE_LABEL: Record<string, string> = {
  transfer: 'Transfer request', share: 'Class request', ticket: 'Ticket', cert_request: 'Certificate request', internship: 'Internship',
  event: 'Event', department: 'Course category', lead_category: 'Lead category', help_request: 'Help request', branch: 'Branch',
  test: 'Test', document: 'Document', letter_template: 'Letter template', announcement_template: 'Ready-made announcement', expense: 'Expense',
}
const uuid = z.string().uuid()
const TABLE = /^[a-z_]+$/

/** Copies a row (and the child rows given) into the bin. Call it before deleting the row, in the same transaction. */
export async function archiveRow(tx: Tx, actor: Actor, a: {
  kind: string; table: string; id: string; title: string; detail?: string | null; branchId?: string | null
  children?: { table: string; col: string }[]
}) {
  for (const t of [a.table, ...(a.children ?? []).map((c) => c.table)]) if (!TABLE.test(t)) throw new Error('Bad table')
  const [parent] = (await tx.execute<{ row: unknown; branch_id: string | null }>(sql`
    select to_jsonb(t) as row, (to_jsonb(t) ->> 'branch_id')::uuid as branch_id from ${sql.raw(a.table)} t where id = ${a.id}`)).rows
  if (!parent) return
  const rows: { table: string; row: unknown }[] = [{ table: a.table, row: parent.row }]
  for (const c of a.children ?? []) {
    if (!TABLE.test(c.col)) throw new Error('Bad column')
    for (const r of (await tx.execute<{ row: unknown }>(sql`select to_jsonb(t) as row from ${sql.raw(c.table)} t where ${sql.raw(c.col)} = ${a.id}`)).rows) rows.push({ table: c.table, row: r.row })
  }
  await tx.execute(sql`
    insert into recycle_archive (kind, entity_id, branch_id, title, detail, rows, deleted_by)
    values (${a.kind}, ${a.id}, ${a.branchId !== undefined ? a.branchId : parent.branch_id}, ${a.title.slice(0, 300)}, ${a.detail?.slice(0, 300) ?? null}, ${JSON.stringify(rows)}::jsonb, ${actor.userId})`)
}

/** Who may put back or remove an archived copy: head office any; a branch with the bin rights, its own branch's. */
async function loadArchive(actor: Actor, rawId: string, needs: 'restore' | 'purge') {
  const id = uuid.parse(rawId)
  const [a] = (await ownerDb.execute<{ id: string; kind: string; entity_id: string; branch_id: string | null; title: string; rows: { table: string; row: Record<string, unknown> }[] }>(sql`
    select id, kind, entity_id, branch_id, title, rows from recycle_archive where id = ${id}`)).rows
  if (!a) throw new Error('This item is no longer in the Recycle Bin')
  const head = actor.role === 'super_admin'
  if (needs === 'purge' && !head) throw new Error('Only head office deletes for good')
  if (needs === 'restore' && !head && !(actor.branchId && a.branch_id === actor.branchId)) throw new Error('Only head office can restore this: it is not your branch’s')
  return a
}

/** Puts an archived record back, with its child rows, exactly as it was. */
export async function restoreArchived(actor: Actor, rawId: string) {
  const a = await loadArchive(actor, rawId, 'restore')
  try {
    await ownerDb.transaction(async (tx) => {
      for (const r of a.rows) {
        if (!TABLE.test(r.table)) throw new Error('Bad table')
        await tx.execute(sql`insert into ${sql.raw(r.table)} select * from jsonb_populate_record(null::${sql.raw(r.table)}, ${JSON.stringify(r.row)}::jsonb)`)
      }
      await tx.execute(sql`delete from recycle_archive where id = ${a.id}`)
      await tx.execute(sql`insert into audit_logs (user_id, action, entity, entity_id) values (${actor.userId}, 'restore', ${a.kind}, ${a.entity_id})`)
    })
  } catch (e) {
    const code = (e as { code?: string; cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code
    if (code === '23505') throw new Error(`${a.title} cannot be put back: one like it exists again (e.g. a new request for the same student)`)
    if (code === '23503') throw new Error(`${a.title} cannot be put back: something it belonged to was deleted too — restore that first`)
    throw e
  }
}

/** Head office removes an archived copy for good. */
export async function purgeArchived(actor: Actor, rawId: string) {
  const a = await loadArchive(actor, rawId, 'purge')
  await ownerDb.transaction(async (tx) => {
    await tx.execute(sql`delete from recycle_archive where id = ${a.id}`)
    await tx.execute(sql`insert into audit_logs (user_id, action, entity, entity_id) values (${actor.userId}, 'purge', ${a.kind}, ${a.entity_id})`)
  })
}

/** The daily job: copies older than the keep period go. */
export async function purgeExpiredArchive(days: number) {
  const r = await ownerDb.execute(sql`delete from recycle_archive where deleted_at < now() - make_interval(days => ${days})`)
  return r.rowCount ?? 0
}

/** For the bin's list (as the person: everyone sees their own; head office all; a branch with bin rights, its branch). */
export async function listArchived(tx: Tx, days: number) {
  return (await tx.execute<{ id: string; kind: string; title: string; detail: string | null; branch: string | null; deleted_at: string; deleted_by: string | null; by_id: string | null }>(sql`
    select a.id, a.kind, a.title, a.detail, b.name as branch, a.deleted_at, u.name as deleted_by, a.deleted_by::text as by_id
    from recycle_archive a left join branches b on b.id = a.branch_id left join users u on u.id = a.deleted_by
    where a.deleted_at > now() - make_interval(days => ${days}) order by a.deleted_at desc limit 1000`)).rows
}

