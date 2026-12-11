// Print Certificates: the printing queue. A certificate shows up here once someone asks for it to be printed ("Request
// printing" on an issued certificate, which also locks it: until then it can still be corrected, so it is not printed). Downloading it to print
// records a row in certificate_prints, and that is what marks it printed (when, by whom, how many times). A registration
// with a project certificate has two to print: the course one and the project one, each marked on its own.
// RLS scopes the rows to the branch; head office sees every branch (or the one picked in the sidebar).
import { sql, type SQL } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'

export type PrintKind = 'course' | 'project'
export type PrintMark = { at: string; by: string | null; times: number } | null
export type PrintRow = {
  certificateId: string; certNo: string; issuedAt: string; hash: string
  /** when printing was asked for, and by whom */
  requestedAt: string | null; requestedBy: string | null
  name: string; regNo: string; course: string; branch: string; projectCertificate: boolean
  coursePrint: PrintMark; projectPrint: PrintMark
  /** every certificate this row needs is printed */
  printed: boolean
}
export type PrintQueue = {
  rows: PrintRow[]; total: number; counts: { waiting: number; printed: number; all: number }
  /** only with a search on: the same counts without it (the cards show them as "of …") */
  unsearched: { waiting: number; printed: number; all: number } | null
}

const LIMIT = 100 // most rows on one page

/** The queue's search and branch: what the list shows, and what "Mark all as printed" marks. */
function queueWhere(q: { q?: string; branchId: string | null }): SQL {
  const term = q.q?.trim()
  const like = term ? `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null
  // only the ones asked to print (and so locked: an unlocked certificate may still be corrected, so it is not printed yet)
  const where: SQL[] = [sql`not ce.is_revoked`, sql`ce.locked_at is not null`, sql`ce.print_requested_at is not null`, sql`(${q.branchId}::uuid is null or ce.branch_id = ${q.branchId}::uuid)`]
  if (like) where.push(sql`(p.first_name || ' ' || coalesce(p.last_name, '') ilike ${like} or p.phone ilike ${like} or r.reg_no ilike ${like} or ce.cert_no ilike ${like})`)
  return sql.join(where, sql` and `)
}

export async function printQueue(tx: Tx, actor: Actor, q: { status?: string; q?: string; branchId: string | null; limit?: number; offset?: number }): Promise<PrintQueue> {
  assertCan(actor, 'read', 'printing')
  const base = queueWhere(q)
  const printed = sql`(pc.n > 0 and (not r.project_certificate or pp.n > 0))`
  const filters = [base]
  if (q.status === 'waiting') filters.push(sql`not ${printed}`)
  if (q.status === 'printed') filters.push(printed)

  // the latest download of each kind, who made it, and how many there were
  const mark = (kind: PrintKind) => sql`left join lateral (select count(*)::int as n, max(x.printed_at)::text as at,
      (select u.name from certificate_prints y left join users u on u.id = y.printed_by where y.certificate_id = ce.id and y.kind = ${kind} order by y.printed_at desc limit 1) as by
    from certificate_prints x where x.certificate_id = ce.id and x.kind = ${kind}) ${sql.raw(kind === 'course' ? 'pc' : 'pp')} on true`
  const FROM = sql`
    from certificates ce
    join registrations r on r.id = ce.registration_id
    join persons p on p.id = r.person_id
    join branches br on br.id = ce.branch_id
    left join courses co on co.id = r.course_id
    left join users rqb on rqb.id = ce.print_requested_by
    ${mark('course')}
    ${mark('project')}`

  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select ce.id, ce.cert_no, ce.issued_at::text as issued_at, ce.verification_hash, ce.print_requested_at::text as requested_at, rqb.name as requested_by, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no,
      coalesce(ce.course_title, co.title, r.custom_course_title, '—') as course, br.name as branch, r.project_certificate,
      pc.n as pc_n, pc.at as pc_at, pc.by as pc_by, pp.n as pp_n, pp.at as pp_at, pp.by as pp_by, ${printed} as printed
    ${FROM} where ${sql.join(filters, sql` and `)}
    -- waiting first, oldest asked first (the order to print in); then the printed ones, newest print first
    order by ${printed}, case when ${printed} then null else ce.print_requested_at end asc, greatest(pc.at, pp.at) desc nulls last
    limit ${Math.min(Math.max(1, q.limit ?? 25), LIMIT)} offset ${Math.max(0, q.offset ?? 0)}`)).rows
  const [c] = (await tx.execute<Record<string, number>>(sql`
    select count(*)::int as all, count(*) filter (where not ${printed})::int as waiting, count(*) filter (where ${printed})::int as printed ${FROM} where ${base}`)).rows
  const num = (v: unknown) => Number(v ?? 0)
  const toMark = (n: unknown, at: unknown, by: unknown): PrintMark => (num(n) ? { at: String(at), by: (by as string) ?? null, times: num(n) } : null)
  const counts = { waiting: num(c?.waiting), printed: num(c?.printed), all: num(c?.all) }
  // with a search on, the cards also show the numbers without it (the branch only)
  let unsearched: PrintQueue['unsearched'] = null
  if (q.q?.trim()) {
    const [u] = (await tx.execute<Record<string, number>>(sql`
      select count(*)::int as all, count(*) filter (where not ${printed})::int as waiting, count(*) filter (where ${printed})::int as printed ${FROM} where ${queueWhere({ branchId: q.branchId })}`)).rows
    unsearched = { waiting: num(u?.waiting), printed: num(u?.printed), all: num(u?.all) }
  }
  return {
    total: q.status === 'waiting' ? counts.waiting : q.status === 'printed' ? counts.printed : counts.all,
    counts, unsearched,
    rows: rows.map((r) => ({
      certificateId: String(r.id), certNo: String(r.cert_no), issuedAt: String(r.issued_at), hash: String(r.verification_hash),
      requestedAt: (r.requested_at as string) ?? null, requestedBy: (r.requested_by as string) ?? null,
      name: String(r.name), regNo: String(r.reg_no), course: String(r.course), branch: String(r.branch), projectCertificate: !!r.project_certificate,
      coursePrint: toMark(r.pc_n, r.pc_at, r.pc_by), projectPrint: toMark(r.pp_n, r.pp_at, r.pp_by), printed: !!r.printed,
    })),
  }
}

/** Certificates waiting to be printed (for "My day" and the bell). */
export async function waitingToPrint(tx: Tx): Promise<number> {
  const [r] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from certificates ce join registrations r on r.id = ce.registration_id
    where not ce.is_revoked and ce.locked_at is not null and ce.print_requested_at is not null and (not exists (select 1 from certificate_prints x where x.certificate_id = ce.id and x.kind = 'course')
      or (r.project_certificate and not exists (select 1 from certificate_prints x where x.certificate_id = ce.id and x.kind = 'project')))`)).rows
  return Number(r?.n ?? 0)
}

/** The certificate about to be downloaded to print: one of this branch's (RLS), still valid, and the kind it has. */
export async function certificateToPrint(tx: Tx, actor: Actor, certificateId: string, kind: PrintKind) {
  assertCan(actor, 'update', 'printing')
  return findToPrint(tx, certificateId, kind)
}

async function findToPrint(tx: Tx, certificateId: string, kind: PrintKind) {
  if (!/^[0-9a-f-]{36}$/i.test(certificateId)) throw new Error('Certificate not found')
  const [c] = (await tx.execute<{ id: string; branch_id: string; cert_no: string; hash: string; is_revoked: boolean; project: boolean; locked: boolean; requested: boolean }>(sql`
    select ce.id, ce.branch_id, ce.cert_no, ce.verification_hash as hash, ce.is_revoked, r.project_certificate as project, (ce.locked_at is not null) as locked,
      (ce.print_requested_at is not null) as requested
    from certificates ce join registrations r on r.id = ce.registration_id where ce.id = ${certificateId}`)).rows
  if (!c) throw new Error('Certificate not found')
  if (c.is_revoked) throw new Error('This certificate was revoked: it is not printed')
  if (!c.locked || !c.requested) throw new Error('Printing was not asked for this certificate yet: use "Request printing" on it (Issue Certificate) first')
  if (kind === 'project' && !c.project) throw new Error('This student has no project certificate')
  return { id: c.id, branchId: c.branch_id, certNo: c.cert_no, hash: c.hash }
}

/** The download went out: the certificate (that kind) is printed. */
export async function recordPrint(tx: Tx, actor: Actor, certificateId: string, kind: PrintKind) {
  const c = await certificateToPrint(tx, actor, certificateId, kind)
  await tx.execute(sql`insert into certificate_prints (certificate_id, branch_id, kind, printed_by) values (${c.id}, ${c.branchId}, ${kind}, ${actor.userId})`)
  await audit(tx, actor, { action: 'print', entity: 'certificate', entityId: c.id, after: { certNo: c.certNo, kind } })
  return c
}

/**
 * Marked printed by hand, without downloading (printed elsewhere, or a pile printed before the queue existed): a print
 * row for each kind this certificate needs that has none yet (course, and project when the student has one). Its own
 * tick, printing:complete. Returns the kinds it marked: none when everything was printed already.
 */
export async function markPrinted(tx: Tx, actor: Actor, certificateId: string): Promise<PrintKind[]> {
  assertCan(actor, 'complete', 'printing')
  const c = await findToPrint(tx, certificateId, 'course')
  const [r] = (await tx.execute<{ project: boolean; course_n: number; project_n: number }>(sql`
    select r.project_certificate as project,
      (select count(*)::int from certificate_prints x where x.certificate_id = ce.id and x.kind = 'course') as course_n,
      (select count(*)::int from certificate_prints x where x.certificate_id = ce.id and x.kind = 'project') as project_n
    from certificates ce join registrations r on r.id = ce.registration_id where ce.id = ${c.id}`)).rows
  const kinds: PrintKind[] = [...(Number(r?.course_n) ? [] : ['course' as const]), ...(r?.project && !Number(r?.project_n) ? ['project' as const] : [])]
  for (const kind of kinds) {
    await tx.execute(sql`insert into certificate_prints (certificate_id, branch_id, kind, printed_by) values (${c.id}, ${c.branchId}, ${kind}, ${actor.userId})`)
    await audit(tx, actor, { action: 'print', entity: 'certificate', entityId: c.id, after: { certNo: c.certNo, kind, how: 'marked by hand, not downloaded' } })
  }
  return kinds
}

/** The most "Mark all as printed" marks in one go. */
export const MARK_ALL_MAX = 1000

/** The certificates still waiting to be printed that match the queue's search (and branch), oldest issued first. */
export async function waitingIds(tx: Tx, actor: Actor, q: { q?: string; branchId: string | null }): Promise<string[]> {
  assertCan(actor, 'read', 'printing')
  const rows = (await tx.execute<{ id: string }>(sql`
    select ce.id from certificates ce join registrations r on r.id = ce.registration_id join persons p on p.id = r.person_id
    where ${queueWhere(q)} and (not exists (select 1 from certificate_prints x where x.certificate_id = ce.id and x.kind = 'course')
      or (r.project_certificate and not exists (select 1 from certificate_prints x where x.certificate_id = ce.id and x.kind = 'project')))
    order by ce.issued_at limit ${MARK_ALL_MAX}`)).rows
  return rows.map((x) => String(x.id))
}
