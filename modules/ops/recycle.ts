// Recycle Bin. Deleting keeps the record for 30 days in the Recycle Bin, which everyone has: each person sees what they
// deleted (and how many days it has left); head office sees every branch's, restores, and alone removes for good. Records
// hidden with deleted_at are listed from their tables; records removed outright were copied to recycle_archive first
// (modules/ops/archive.ts). Otherwise: the daily "purge" job removes what is older. Hidden by the database: random calls,
// leads, registrations and website leads (policy not_deleted); hidden by the screens: courses, batches and staff,
// whose names older records still show, so those are never removed for good (only kept hidden).
// Removing for good deletes the item's own rows (its history, installments, documents...) and lets go of links from
// other records. It refuses anything that has money or a certificate behind it: payments, receipts and issued
// certificates are never deleted.
import { assertRunsOnline } from '@/modules/academics/online-cover'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { ownerDb as db } from '@/lib/db/client' // owner: TRUNCATE / purge (see lib/db/client.ts)
import type { Actor, Tx } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { ARCHIVE_LABEL, listArchived, purgeArchived, purgeExpiredArchive, restoreArchived } from '@/modules/ops/archive'
import { assertBranchMayChange } from '@/modules/users/service'
import { dropCache } from '@/lib/cache'

export const KEEP_DAYS = 30
export const KINDS = {
  call: { table: 'calls', label: 'Random call', purge: true },
  lead: { table: 'enquiries', label: 'Lead / enquiry', purge: true },
  web_lead: { table: 'web_leads', label: 'Website lead', purge: true },
  registration: { table: 'registrations', label: 'Registration', purge: true },
  course: { table: 'courses', label: 'Course', purge: false },
  batch: { table: 'batches', label: 'Batch', purge: false },
  user: { table: 'users', label: 'Staff login', purge: false },
  note: { table: 'notes', label: 'Note', purge: true },
  announcement: { table: 'announcements', label: 'Announcement', purge: true },
  master_class: { table: 'master_classes', label: 'Master class', purge: true },
} as const
export type Kind = keyof typeof KINDS
const PROTECTED = ['payments', 'receipts', 'certificates', 'audit_logs']
const uuid = z.string().uuid()

/** Lets the statement see (and change) rows that are in the bin. */
async function showDeleted(tx: Tx, on: boolean) {
  await tx.execute(sql`select set_config('app.show_deleted', ${on ? 'on' : ''}, true)`)
}
async function softDelete(tx: Tx, actor: Actor, kind: Kind, id: string, before: Record<string, unknown>, extra = sql``) {
  await showDeleted(tx, true)
  await tx.execute(sql`update ${sql.raw(KINDS[kind].table)} set deleted_at = now(), deleted_by = ${actor.userId} ${extra} where id = ${id}`)
  await showDeleted(tx, false)
  await audit(tx, actor, { action: 'delete', entity: kind, entityId: id, before })
}

// ---- deleting

/** A registration, with a reason. In one go: it is discontinued, every payment still standing is cancelled (reversed
 * as a wrong entry with that reason, so it leaves every collection figure; the receipt shows CANCELLED and the
 * receipt numbers stay gapless), then it goes to the Recycle Bin. */
export async function deleteRegistration(tx: Tx, actor: Actor, rawId: string, rawReason: string) {
  assertCan(actor, 'delete', 'registration')
  const id = uuid.parse(rawId)
  const reason = String(rawReason ?? '').trim()
  if (reason.length < 3) throw new Error('Write why this registration is being deleted')
  const [r] = (await tx.execute<{ reg_no: string; branch_id: string; status: string; cert: number }>(sql`
    select r.reg_no, r.branch_id, r.status::text as status,
      (select count(*)::int from certificates c where c.registration_id = r.id) as cert
    from registrations r where r.id = ${id} for update`)).rows
  if (!r) throw new Error('Registration not found')
  // its certificate is revoked (the online check then says so); only head office may revoke one
  if (r.cert && actor.role !== 'super_admin') throw new Error('A certificate was issued for this registration: only head office can delete it')
  const note = `Registration deleted: ${reason}`
  if (r.cert) await tx.execute(sql`update certificates set is_revoked = true, revoked_reason = ${note.slice(0, 500)}, revoked_at = now(), revoked_by = ${actor.userId}
    where registration_id = ${id} and not is_revoked`)
  if (r.status !== 'discontinued') {
    await tx.execute(sql`insert into registration_events (registration_id, branch_id, by_user, from_status, to_status, note)
      values (${id}, ${r.branch_id}, ${actor.userId}, ${r.status}::registration_status, 'discontinued', ${note})`)
    await tx.execute(sql`update registrations set status = 'discontinued', updated_at = now() where id = ${id}`)
  }
  const open = (await tx.execute<{ id: string; amount: number; branch_id: string; receipt_no: string | null }>(sql`
    select p.id, p.amount, p.branch_id, rc.receipt_no from payments p left join receipts rc on rc.payment_id = p.id
    where p.registration_id = ${id} and not exists (select 1 from payment_reversals v where v.payment_id = p.id)`)).rows
  for (const p of open) {
    await tx.execute(sql`insert into payment_reversals (payment_id, branch_id, registration_id, kind, reason, reversed_by)
      values (${p.id}, ${p.branch_id}, ${id}, 'wrong_entry', ${note}, ${actor.userId})`)
    await tx.execute(sql`insert into fee_ledger (branch_id, registration_id, entry_type, amount, ref_id, note, created_by)
      values (${r.branch_id}, ${id}, 'refund', ${p.amount}, ${p.id}, ${`Wrong entry reversed · receipt ${p.receipt_no ?? '-'} · ${note}`}, ${actor.userId})`)
  }
  await tx.execute(sql`update installments set status = 'cancelled' where registration_id = ${id} and status = 'scheduled'`)
  // before it goes to the bin (a deleted registration is hidden from the queries)
  await unjoinEnquiry(tx, actor, id, `Registration ${r.reg_no} deleted (${reason.slice(0, 200)}): no longer joined`)
  await softDelete(tx, actor, 'registration', id, { regNo: r.reg_no, reason, paymentsCancelled: open.length, amountCancelled: open.reduce((s, p) => s + Number(p.amount), 0) })
}

/** The statuses an enquiry goes back to when its registration is deleted (follow-up needs a date, so it becomes Contacted). */
const BACK_TO = ['new', 'contacted', 'demo'] as const

/**
 * An enquiry is "Joined" only while a registration made from it stands. When the registration is deleted (and no other
 * live registration uses the enquiry), the enquiry goes back to the status it had before it was joined (New, Contacted
 * or Demo; otherwise Contacted), with a note in its history, so it is followed up and can be registered again.
 */
export async function unjoinEnquiry(tx: Tx, actor: Actor, registrationId: string, note: string) {
  const [e] = (await tx.execute<{ id: string; branch_id: string; status: string; prev: string | null }>(sql`
    select e.id, e.branch_id, e.status::text as status,
      (select ev.from_status::text from enquiry_events ev where ev.enquiry_id = e.id and ev.to_status = 'joined' order by ev.at desc limit 1) as prev
    from registrations r join enquiries e on e.id = r.enquiry_id
    where r.id = ${registrationId} and e.status = 'joined'
      and not exists (select 1 from registrations o where o.enquiry_id = e.id and o.id <> r.id and o.deleted_at is null)`)).rows
  if (!e) return null
  const to = (BACK_TO as readonly string[]).includes(e.prev ?? '') ? e.prev! : 'contacted'
  await tx.execute(sql`update enquiries set status = ${to}::enquiry_status, next_follow_up = null, updated_at = now() where id = ${e.id}`)
  await tx.execute(sql`insert into enquiry_events (enquiry_id, branch_id, by_user, from_status, to_status, note)
    values (${e.id}, ${e.branch_id}, ${actor.userId}, 'joined', ${to}::enquiry_status, ${note.slice(0, 1000)})`)
  return to
}

export async function deleteCourse(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'delete', 'catalog')
  const id = uuid.parse(rawId)
  const [c] = (await tx.execute<{ title: string }>(sql`select title from courses where id = ${id}`)).rows
  if (!c) throw new Error('Course not found')
  await softDelete(tx, actor, 'course', id, { title: c.title }, sql`, is_active = false`)
}

export async function deleteBatch(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'delete', 'batch')
  const id = uuid.parse(rawId)
  const [b] = (await tx.execute<{ name: string; is_online: boolean; branch_id: string }>(sql`select name, is_online, branch_id from batches where id = ${id}`)).rows
  if (!b) throw new Error('Batch not found')
  if (b.is_online) await assertRunsOnline(tx, actor, b.branch_id)
  await softDelete(tx, actor, 'batch', id, { name: b.name }, sql`, is_active = false`)
}

/** A staff login: signed out at once and hidden. Head office logins only by head office; never one's own. */
export async function deleteUser(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'delete', 'user')
  const id = uuid.parse(rawId)
  if (id === actor.userId) throw new Error('You cannot delete your own login')
  const [u] = (await tx.execute<{ name: string; email: string; ho: boolean }>(sql`
    select name, email, exists (select 1 from user_roles r where r.user_id = users.id and r.role = 'super_admin') as ho from users where id = ${id} and deleted_at is null`)).rows
  if (!u) throw new Error('User not found')
  if (u.ho && actor.role !== 'super_admin') throw new Error('Only head office can delete a head-office login')
  await assertBranchMayChange(tx, actor, id)
  await softDelete(tx, actor, 'user', id, { name: u.name, email: u.email }, sql`, is_active = false`)
}

/** A website lead not yet made a lead in a branch. */
export async function deleteWebLeadSoft(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'delete', 'weblead')
  const id = uuid.parse(rawId)
  const [w] = (await tx.execute<{ name: string; site_host: string; enquiry_id: string | null }>(sql`select name, site_host, enquiry_id from web_leads where id = ${id} for update`)).rows
  if (!w) throw new Error('Website lead not found')
  if (w.enquiry_id) throw new Error('It is already a lead in a branch. Delete the lead there instead.')
  await softDelete(tx, actor, 'web_lead', id, { name: w.name, site: w.site_host })
}

// ---- the bin

/** kind 'archive': a copy of a record removed outright (label says what it was). mine: deleted by the person looking. */
export type BinRow = { kind: Kind | 'archive'; label: string; id: string; title: string; detail: string | null; branch: string | null; deletedAt: string; deletedBy: string | null; daysLeft: number; purge: boolean; mine: boolean }

/** Head office sees (and restores) every branch's deleted records; anyone else given the Recycle Bin, their own branch's. */
const headOffice = (actor: Actor) => actor.role === 'super_admin'

/** The branch a deleted record belongs to (a course belongs to every branch: null). Read as owner, so deleted rows show. */
async function itemBranch(kind: Kind, id: string): Promise<string | null> {
  if (kind === 'course') return null
  const [r] = (await db.execute<{ branch_id: string | null }>(sql`select branch_id from ${sql.raw(KINDS[kind].table)} where id = ${id}`)).rows
  return r?.branch_id ?? null
}
async function assertMayTouch(actor: Actor, kind: Kind, id: string) {
  if (headOffice(actor)) return
  const branch = await itemBranch(kind, id)
  if (!actor.branchId || branch !== actor.branchId) throw new Error('Only head office can restore or delete this: it is not your branch’s')
}

/** Everything deleted in the last 30 days, newest first: head office every branch; whoever has the bin rights, their
 * branch; everyone else, what they deleted themselves. */
export async function listRecycle(tx: Tx, actor: Actor): Promise<BinRow[]> {
  await showDeleted(tx, true)
  const PERSON = sql`trim(p.first_name || ' ' || coalesce(p.last_name, ''))`
  const all = headOffice(actor), branch = !all && can(actor, 'read', 'recycle')
  const me = `'${uuid.parse(actor.userId)}'::uuid`
  const fresh = (col: string, branchCol: string | null) => sql.raw(`${col} > now() - interval '${KEEP_DAYS} days'`
    + (all ? '' : branch && branchCol ? ` and ${branchCol} = '${actor.branchId ?? '00000000-0000-0000-0000-000000000000'}'::uuid` : ` and ${col.split('.')[0]}.deleted_by = ${me}`))
  const rows = (await tx.execute<{ kind: Kind; id: string; title: string; detail: string | null; branch: string | null; deleted_at: string; deleted_by: string | null; by_id: string | null }>(sql`
    select 'call' as kind, k.id, ${PERSON} as title, p.phone as detail, b.name as branch, k.deleted_at, u.name as deleted_by, k.deleted_by::text as by_id
      from calls k left join persons p on p.id = k.person_id left join branches b on b.id = k.branch_id left join users u on u.id = k.deleted_by where ${fresh('k.deleted_at', 'k.branch_id')}
    union all
    select 'lead', e.id, ${PERSON} || ' · ' || e.enquiry_no, p.phone, b.name, e.deleted_at, u.name, e.deleted_by::text
      from enquiries e join persons p on p.id = e.person_id left join branches b on b.id = e.branch_id left join users u on u.id = e.deleted_by where ${fresh('e.deleted_at', 'e.branch_id')}
    union all
    select 'web_lead', w.id, w.name, coalesce(w.phone, '') || ' · ' || w.site_host, b.name, w.deleted_at, u.name, w.deleted_by::text
      from web_leads w left join branches b on b.id = w.branch_id left join users u on u.id = w.deleted_by where ${fresh('w.deleted_at', 'w.branch_id')}
    union all
    select 'registration', r.id, ${PERSON} || ' · ' || r.reg_no, coalesce(c.title, r.custom_course_title), b.name, r.deleted_at, u.name, r.deleted_by::text
      from registrations r join persons p on p.id = r.person_id left join courses c on c.id = r.course_id left join branches b on b.id = r.branch_id left join users u on u.id = r.deleted_by where ${fresh('r.deleted_at', 'r.branch_id')}
    union all
    select 'course', c.id, c.title, d.name, null, c.deleted_at, u.name, c.deleted_by::text
      from courses c left join departments d on d.id = c.department_id left join users u on u.id = c.deleted_by where ${fresh('c.deleted_at', null)}
    union all
    select 'batch', bt.id, bt.name, null, b.name, bt.deleted_at, u.name, bt.deleted_by::text
      from batches bt left join branches b on b.id = bt.branch_id left join users u on u.id = bt.deleted_by where ${fresh('bt.deleted_at', 'bt.branch_id')}
    union all
    select 'user', x.id, x.name, x.email, b.name, x.deleted_at, u.name, x.deleted_by::text
      from users x left join branches b on b.id = x.branch_id left join users u on u.id = x.deleted_by where ${fresh('x.deleted_at', 'x.branch_id')}
    union all
    select 'note', n.id, n.title, coalesce(bt.name, 'No batch'), b.name, n.deleted_at, u.name, n.deleted_by::text
      from notes n left join batches bt on bt.id = n.batch_id left join branches b on b.id = n.branch_id left join users u on u.id = n.deleted_by where n.deleted_at is not null and ${fresh('n.deleted_at', 'n.branch_id')}
    union all
    select 'announcement', an.id, an.title, null, b.name, an.deleted_at, u.name, an.deleted_by::text
      from announcements an left join branches b on b.id = an.branch_id left join users u on u.id = an.deleted_by where an.deleted_at is not null and ${fresh('an.deleted_at', 'an.branch_id')}
    union all
    select 'master_class', mc.id, mc.title, mc.instructor, b.name, mc.deleted_at, u.name, mc.deleted_by::text
      from master_classes mc left join branches b on b.id = mc.branch_id left join users u on u.id = mc.deleted_by where mc.deleted_at is not null and ${fresh('mc.deleted_at', 'mc.branch_id')}
    order by 6 desc limit 1000`)).rows
  await showDeleted(tx, false)
  const left = (at: string) => Math.max(0, KEEP_DAYS - Math.floor((Date.now() - new Date(at).getTime()) / 864e5))
  const archived = (await listArchived(tx, KEEP_DAYS)).map((r) => ({
    kind: 'archive' as const, label: ARCHIVE_LABEL[r.kind] ?? r.kind, id: r.id, title: r.title.replace(/^[^:]+: /, ''), detail: r.detail, branch: r.branch, deletedBy: r.deleted_by,
    deletedAt: new Date(r.deleted_at).toISOString(), purge: true, daysLeft: left(r.deleted_at), mine: r.by_id === actor.userId,
  }))
  return [...rows.map((r) => ({
    kind: r.kind, label: KINDS[r.kind].label, id: r.id, title: r.title, detail: r.detail, branch: r.branch, deletedBy: r.deleted_by, deletedAt: new Date(r.deleted_at).toISOString(), purge: KINDS[r.kind].purge,
    daysLeft: left(r.deleted_at), mine: r.by_id === actor.userId,
  })), ...archived].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
}

export async function restoreItem(tx: Tx, actor: Actor, kind: Kind | 'archive', rawId: string) {
  assertCan(actor, 'update', 'recycle')
  if (kind === 'archive') return restoreArchived(actor, rawId)
  if (!Object.hasOwn(KINDS, kind)) throw new Error('Unknown item')
  if (kind === 'user') assertCan(actor, 'update', 'user') // a staff login comes back only for someone who manages staff
  const id = uuid.parse(rawId)
  await assertMayTouch(actor, kind, id)
  await showDeleted(tx, true)
  if (kind === 'course') {
    // its name may have been given to a new course since it was deleted
    const [dup] = (await tx.execute<{ title: string }>(sql`select o.title from courses c join courses o on o.department_id = c.department_id and lower(o.title) = lower(c.title)
      and o.id <> c.id and o.deleted_at is null where c.id = ${id}`)).rows
    if (dup) throw new Error(`A course named "${dup.title}" was added in this category after this one was deleted: rename one of them first`)
  }
  const extra = kind === 'course' || kind === 'batch' || kind === 'user' ? sql`, is_active = true` : sql``
  const res = await tx.execute(sql`update ${sql.raw(KINDS[kind].table)} set deleted_at = null, deleted_by = null ${extra} where id = ${id} and deleted_at is not null returning id`)
  await showDeleted(tx, false)
  if (!res.rows.length) throw new Error('This item is no longer in the Recycle Bin')
  if (kind === 'registration') {
    // the student is registered again: their enquiry is Joined again
    const [e] = (await tx.execute<{ id: string; branch_id: string; status: string; reg_no: string }>(sql`
      select e.id, e.branch_id, e.status::text as status, r.reg_no from registrations r join enquiries e on e.id = r.enquiry_id where r.id = ${id} and e.status <> 'joined'`)).rows
    if (e) {
      await tx.execute(sql`update enquiries set status = 'joined', next_follow_up = null, updated_at = now() where id = ${e.id}`)
      await tx.execute(sql`insert into enquiry_events (enquiry_id, branch_id, by_user, from_status, to_status, note)
        values (${e.id}, ${e.branch_id}, ${actor.userId}, ${e.status}::enquiry_status, 'joined', ${`Registration ${e.reg_no} restored from the Recycle Bin`})`)
    }
  }
  await audit(tx, actor, { action: 'restore', entity: kind, entityId: id })
}

// ---- removing for good

type Ref = { child: string; col: string; nullable: boolean }
/** Tables with no `id` of their own (link rows, a payment's reversal, a student's topics): their rows are deleted directly. */
let NO_ID: string[] = []
let refsCache: Map<string, Ref[]> | null = null
async function refsTo(tx: Tx, table: string): Promise<Ref[]> {
  if (!refsCache) {
    refsCache = new Map()
    NO_ID = (await tx.execute<{ t: string }>(sql`
      select c.relname as t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'id' and not a.attisdropped)`)).rows.map((r) => r.t)
    const rows = (await tx.execute<{ parent: string; child: string; col: string; nullable: boolean }>(sql`
      select c.confrelid::regclass::text as parent, c.conrelid::regclass::text as child, a.attname as col, not a.attnotnull as nullable
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace and array_length(c.conkey, 1) = 1`)).rows
    for (const r of rows) refsCache.set(r.parent, [...(refsCache.get(r.parent) ?? []), { child: r.child, col: r.col, nullable: r.nullable }])
  }
  return refsCache.get(table) ?? []
}

/** Deletes rows of `table` with these ids: first their own child rows (or the link, when it may be empty). */
export async function removeRows(tx: Tx, table: string, ids: string[], depth: number, keep: string[] = PROTECTED) {
  if (!ids.length) return
  if (depth > 6) throw new Error(`Too deep at ${table}`)
  const list = sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)
  for (const ref of await refsTo(tx, table)) {
    const child = ref.child.replace(/"/g, '')
    if (child === table) continue
    const rows = (await tx.execute<{ id: string }>(sql`select ${sql.raw(NO_ID.includes(child) ? 'ctid::text' : 'id::text')} as id from ${sql.raw(ref.child)} where ${sql.raw(`"${ref.col}"`)} in (${list})`)).rows
    if (!rows.length) continue
    if (keep.includes(child)) throw new Error(`it has ${child.replace(/_/g, ' ')}`)
    if (ref.nullable) await tx.execute(sql`update ${sql.raw(ref.child)} set ${sql.raw(`"${ref.col}"`)} = null where ${sql.raw(`"${ref.col}"`)} in (${list})`)
    else if (NO_ID.includes(child)) await tx.execute(sql`delete from ${sql.raw(ref.child)} where ${sql.raw(`"${ref.col}"`)} in (${list})`)
    else await removeRows(tx, child, rows.map((r) => r.id), depth + 1, keep)
  }
  await tx.execute(sql`delete from ${sql.raw(`"${table}"`)} where id in (${list})`)
}

/** Removes one bin item for good. Runs on the server's own connection, with history deletes allowed for this item only. */
const KEPT_FOR_CERTIFICATE = 'kept hidden: a certificate was issued, and its link must keep working'
async function purgeOne(kind: Kind, id: string): Promise<string | null> {
  if (!KINDS[kind].purge) return 'kept hidden (older records still show it)'
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true), set_config('app.show_deleted', 'on', true), set_config('app.purging', 'on', true)`)
      const [row] = (await tx.execute(sql`select 1 from ${sql.raw(KINDS[kind].table)} where id = ${id} and deleted_at is not null`)).rows
      if (!row) throw new Error('not in the Recycle Bin')
      // a certificate was issued: its printed QR / link must keep answering (as REVOKED), so the registration stays, hidden
      if (kind === 'registration' && (await tx.execute(sql`select 1 from certificates where registration_id = ${id} limit 1`)).rows.length) throw new Error(KEPT_FOR_CERTIFICATE)
      // a deleted registration goes with everything: payments, receipts, reversals, fee entries
      await removeRows(tx as unknown as Tx, KINDS[kind].table, [id], 0, kind === 'registration' ? ['audit_logs'] : PROTECTED)
    })
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

/** "Delete for good" from the Recycle Bin. */
export async function purgeItem(actor: Actor, kind: Kind | 'archive', rawId: string) {
  if (!can(actor, 'delete', 'recycle') || !headOffice(actor)) throw new Error('Only head office deletes for good')
  if (kind === 'archive') return purgeArchived(actor, rawId)
  if (!Object.hasOwn(KINDS, kind)) throw new Error('Unknown item')
  const id = uuid.parse(rawId)
  await assertMayTouch(actor, kind, id)
  const why = await purgeOne(kind, id)
  dropCache() // the server's own connection skips withTenant, which empties the cache after other writes
  if (why) throw new Error(`Could not delete for good: ${why}`)
  await db.transaction(async (tx) => { await tx.execute(sql`insert into audit_logs (user_id, action, entity, entity_id) values (${actor.userId}, 'purge', ${kind}, ${id})`) })
}

/** The daily job: removes for good what has been in the bin for more than 30 days. */
export async function purgeExpired() {
  const due = await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.show_deleted', 'on', true)`)
    const out: { kind: Kind; id: string }[] = []
    for (const [kind, k] of Object.entries(KINDS) as [Kind, (typeof KINDS)[Kind]][]) {
      if (!k.purge) continue
      const rows = (await tx.execute<{ id: string }>(sql.raw(`select id::text from ${k.table} where deleted_at < now() - interval '${KEEP_DAYS} days' limit 500`))).rows
      out.push(...rows.map((r) => ({ kind, id: r.id })))
    }
    return out
  })
  let removed = await purgeExpiredArchive(KEEP_DAYS) // copies of records removed outright
  const kept: string[] = []
  for (const d of due) {
    const why = await purgeOne(d.kind, d.id)
    if (why) { kept.push(`${d.kind} ${d.id.slice(0, 8)}: ${why}`); log.warn('recycle.purge_skipped', { ...d, why }) } else removed++
  }
  if (removed) dropCache()
  return { ok: true, summary: { due: due.length, removed, kept: kept.length, notes: kept.slice(0, 20).join('; ') || null } }
}
