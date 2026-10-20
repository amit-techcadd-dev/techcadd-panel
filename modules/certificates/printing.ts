// Print Certificates: the printing queue. Every certificate issued (not revoked) shows up here; downloading it to print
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
  name: string; regNo: string; course: string; branch: string; projectCertificate: boolean
  coursePrint: PrintMark; projectPrint: PrintMark
  /** every certificate this row needs is printed */
  printed: boolean
}
export type PrintQueue = { rows: PrintRow[]; total: number; counts: { waiting: number; printed: number; all: number } }

const LIMIT = 300

export async function printQueue(tx: Tx, actor: Actor, q: { status?: string; q?: string; branchId: string | null }): Promise<PrintQueue> {
  assertCan(actor, 'read', 'printing')
  const term = q.q?.trim()
  const like = term ? `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null
  const where: SQL[] = [sql`not ce.is_revoked`, sql`(${q.branchId}::uuid is null or ce.branch_id = ${q.branchId}::uuid)`]
  if (like) where.push(sql`(p.first_name || ' ' || coalesce(p.last_name, '') ilike ${like} or p.phone ilike ${like} or r.reg_no ilike ${like} or ce.cert_no ilike ${like})`)
  const base = sql.join(where, sql` and `)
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
    ${mark('course')}
    ${mark('project')}`

  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select ce.id, ce.cert_no, ce.issued_at::text as issued_at, ce.verification_hash, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no,
      coalesce(ce.course_title, co.title, r.custom_course_title, '—') as course, br.name as branch, r.project_certificate,
      pc.n as pc_n, pc.at as pc_at, pc.by as pc_by, pp.n as pp_n, pp.at as pp_at, pp.by as pp_by, ${printed} as printed
    ${FROM} where ${sql.join(filters, sql` and `)}
    -- waiting first, oldest issued first (the order to print in); then the printed ones, newest print first
    order by ${printed}, case when ${printed} then null else ce.issued_at end asc, greatest(pc.at, pp.at) desc nulls last
    limit ${LIMIT}`)).rows
  const [c] = (await tx.execute<Record<string, number>>(sql`
    select count(*)::int as all, count(*) filter (where not ${printed})::int as waiting, count(*) filter (where ${printed})::int as printed ${FROM} where ${base}`)).rows
  const num = (v: unknown) => Number(v ?? 0)
  const toMark = (n: unknown, at: unknown, by: unknown): PrintMark => (num(n) ? { at: String(at), by: (by as string) ?? null, times: num(n) } : null)
  const counts = { waiting: num(c?.waiting), printed: num(c?.printed), all: num(c?.all) }
  return {
    total: q.status === 'waiting' ? counts.waiting : q.status === 'printed' ? counts.printed : counts.all,
    counts,
    rows: rows.map((r) => ({
      certificateId: String(r.id), certNo: String(r.cert_no), issuedAt: String(r.issued_at), hash: String(r.verification_hash),
      name: String(r.name), regNo: String(r.reg_no), course: String(r.course), branch: String(r.branch), projectCertificate: !!r.project_certificate,
      coursePrint: toMark(r.pc_n, r.pc_at, r.pc_by), projectPrint: toMark(r.pp_n, r.pp_at, r.pp_by), printed: !!r.printed,
    })),
  }
}

/** Certificates waiting to be printed (for "My day" and the bell). */
export async function waitingToPrint(tx: Tx): Promise<number> {
  const [r] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from certificates ce join registrations r on r.id = ce.registration_id
    where not ce.is_revoked and (not exists (select 1 from certificate_prints x where x.certificate_id = ce.id and x.kind = 'course')
      or (r.project_certificate and not exists (select 1 from certificate_prints x where x.certificate_id = ce.id and x.kind = 'project')))`)).rows
  return Number(r?.n ?? 0)
}

/** The certificate about to be downloaded to print: one of this branch's (RLS), still valid, and the kind it has. */
export async function certificateToPrint(tx: Tx, actor: Actor, certificateId: string, kind: PrintKind) {
  assertCan(actor, 'update', 'printing')
  if (!/^[0-9a-f-]{36}$/i.test(certificateId)) throw new Error('Certificate not found')
  const [c] = (await tx.execute<{ id: string; branch_id: string; cert_no: string; hash: string; is_revoked: boolean; project: boolean }>(sql`
    select ce.id, ce.branch_id, ce.cert_no, ce.verification_hash as hash, ce.is_revoked, r.project_certificate as project
    from certificates ce join registrations r on r.id = ce.registration_id where ce.id = ${certificateId}`)).rows
  if (!c) throw new Error('Certificate not found')
  if (c.is_revoked) throw new Error('This certificate was revoked: it is not printed')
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
