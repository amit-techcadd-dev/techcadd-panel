// Documents: the certificate desk in two lists.
//   Certificate Requests: every student with their joining date, course and fees (clear or due), and where their
//     certificate request stands: not asked yet -> waiting for accounts -> approved by accounts -> issued (or rejected).
//   Issue Certificate: students whose course is complete and whose request accounts has approved, ready to issue;
//     the requests still pending (waiting for accounts, or approved with the course still running);
//     and the certificates already issued.
// The steps themselves (request, accounts approval, issue) are the existing ones in ./service. RLS scopes the rows to
// the branch; head office sees every branch (or the one picked in the sidebar).
import { sql, type SQL } from 'drizzle-orm'
import { assertCan, can } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'

export type CertStage = 'none' | 'waiting' | 'approved' | 'rejected' | 'issued' | 'revoked'
export type CertDeskRow = {
  registrationId: string; regNo: string; name: string; phone: string; course: string; branch: string
  joined: string; expectedEnd: string | null; courseComplete: boolean; projectCertificate: boolean
  daysLeft: number | null // days until the course ends (0 or less = ended); null when no end date
  totalFee: number; paid: number; balance: number
  stage: CertStage
  requestId: string | null; requestedAt: string | null; requestedBy: string | null
  clearedAt: string | null; clearedBy: string | null; rejectionReason: string | null
  /** what the certificate will print instead of the course's own (asked for with the request); null = the course's */
  certCourseTitle: string | null; certTools: string[] | null
  certificateId: string | null; certNo: string | null; issuedAt: string | null; verificationHash: string | null
  /** who issued the certificate (shown to staff on the desk) */
  issuedBy: string | null
  /** the course certificate was downloaded to print (Print Certificates): the latest time */
  printedAt: string | null
  /** printed or locked by hand: what it prints can no longer be corrected (revoke and issue again) */
  locked: boolean
  /** "Request printing" done: it is in Print Certificates (when, by whom) */
  printRequest: { at: string; by: string | null } | null
  /** the latest certificate was revoked (by head office): why, when, by whom */
  revoked: { reason: string | null; at: string | null; by: string | null } | null
  blockers: string[] // what still stops the certificate being issued (fees, attendance, capstone, course not finished)
}
type CardKey = 'none' | 'waiting' | 'approved' | 'issued' | 'revoked' | 'due' | 'ready' | 'pending'
export type CertDesk = {
  rows: CertDeskRow[]; total: number; /** amounts hidden (no "See their fees"): balance is 1 when something is due */ feesHidden: boolean; counts: Record<CertStage | 'due' | 'clear' | 'ready' | 'pending' | 'thisMonth' | 'nextMonth' | 'all', number>
  /** Only with a search, tab or filter on: the cards counted for what the list shows, and without any filter. */
  cards?: { filtered: Record<CardKey, number>; all: Record<CardKey, number> }
  /** what the course and department filters offer: those of the students in this list */
  options: { courses: { id: string; title: string }[]; departments: { id: string; name: string }[] }
}

/** The desk's filters: search, step, fees, completion month, and the issue date (from-to), course and department. */
export type CertDeskQuery = { list: 'requests' | 'issue'; q?: string; stage?: string; fee?: string; period?: string; from?: string; to?: string; course?: string; dept?: string; today: string; branchId: string | null }
const DAY = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/i

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const LIMIT = 300

export async function certificateDesk(tx: Tx, actor: Actor, q: CertDeskQuery): Promise<CertDesk> {
  assertCan(actor, 'read', 'certificate')
  const b = q.branchId
  const term = q.q?.trim()
  const like = term ? `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null

  const stageSql = sql`(case
      when ce.id is not null and not ce.is_revoked then 'issued'
      -- revoked, and not asked for again since: still 'revoked' (asked again: the new request's step below)
      when ce.id is not null and (rq.id is null or rq.id = ce.request_id or (ce.request_id is null and rq.requested_at < ce.issued_at)) then 'revoked'
      when rq.status = 'rejected' then 'rejected'
      when rq.status = 'pending' and rq.fee_cleared_at is not null then 'approved'
      when rq.status = 'pending' then 'waiting'
      else 'none' end)`
  const complete = sql`(r.status = 'completed' or (r.expected_end_date is not null and r.expected_end_date <= ${q.today}::date))`
  const ready = sql`(${stageSql} = 'approved' and ${complete})`
  // asked for, not issued yet and not ready either: accounts still has to approve, or the course is still running
  const pending = sql`(${stageSql} = 'waiting' or (${stageSql} = 'approved' and not ${complete}))`
  const where: SQL[] = [
    sql`(${b}::uuid is null or r.branch_id = ${b}::uuid)`,
    sql`r.status in ('active', 'completed', 'on_hold')`,
  ]
  if (like) where.push(sql`(p.first_name || ' ' || coalesce(p.last_name, '') ilike ${like} or p.phone ilike ${like} or r.reg_no ilike ${like})`)
  if (q.list === 'issue') where.push(sql`${stageSql} in ('issued', 'revoked', 'approved', 'waiting')`)
  // the course-completion tabs: courses ending this calendar month, next month, or all
  const thisMonth = sql`(r.expected_end_date >= date_trunc('month', ${q.today}::date) and r.expected_end_date < date_trunc('month', ${q.today}::date) + interval '1 month')`
  const nextMonth = sql`(r.expected_end_date >= date_trunc('month', ${q.today}::date) + interval '1 month' and r.expected_end_date < date_trunc('month', ${q.today}::date) + interval '2 months')`
  const all = sql.join(where, sql` and `)
  if (q.period === 'this') where.push(thisMonth)
  if (q.period === 'next') where.push(nextMonth)
  const base = sql.join(where, sql` and `)

  const filters: SQL[] = [base]
  if (q.stage && ['none', 'waiting', 'approved', 'rejected', 'issued', 'revoked'].includes(q.stage)) filters.push(sql`${stageSql} = ${q.stage}`)
  if (q.stage === 'ready') filters.push(ready)
  if (q.stage === 'pending') filters.push(pending)
  if (q.fee === 'due') filters.push(sql`coalesce(fb.balance, 0) > 0`)
  if (q.fee === 'clear') filters.push(sql`coalesce(fb.balance, 0) <= 0`)
  // the issue date as printed (a corrected one, else the day it was issued, India time): only issued certificates match
  const issuedOn = sql`coalesce(ce.issued_on, (ce.issued_at at time zone 'Asia/Kolkata')::date)`
  if (q.from && DAY.test(q.from)) filters.push(sql`ce.id is not null and ${issuedOn} >= ${q.from}::date`)
  if (q.to && DAY.test(q.to)) filters.push(sql`ce.id is not null and ${issuedOn} <= ${q.to}::date`)
  if (q.course && UUID.test(q.course)) filters.push(sql`r.course_id = ${q.course}::uuid`)
  if (q.dept && UUID.test(q.dept)) filters.push(sql`r.department_id = ${q.dept}::uuid`)
  const filtered = sql.join(filters, sql` and `)

  const FROM = sql`
    from registrations r
    join persons p on p.id = r.person_id
    join branches br on br.id = r.branch_id
    left join courses co on co.id = r.course_id
    left join v_fee_balance fb on fb.registration_id = r.id
    left join v_certificate_eligibility el on el.registration_id = r.id
    left join lateral (select x.* from certificate_requests x where x.registration_id = r.id order by x.requested_at desc, (x.status = 'pending') desc limit 1) rq on true
    left join users rb on rb.id = rq.requested_by
    left join users cb on cb.id = rq.fee_cleared_by
    left join lateral (select x.* from certificates x where x.registration_id = r.id order by x.is_revoked, x.issued_at desc limit 1) ce on true
    left join users vb on vb.id = ce.revoked_by
    left join users ib on ib.id = ce.issued_by
    left join users pqb on pqb.id = ce.print_requested_by
    left join lateral (select max(x.printed_at)::text as at from certificate_prints x where x.certificate_id = ce.id and x.kind = 'course') pr on true`

  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select r.id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone,
      -- an issued certificate: the course name it prints (corrected in Edit / Correct), else the course's
      coalesce(case when ce.id is not null and not ce.is_revoked then ce.course_title end, co.title, r.custom_course_title, '—') as course, br.name as branch,
      coalesce(r.joining_date, r.enrollment_date)::text as joined, r.expected_end_date::text as expected_end, ${complete} as complete, r.project_certificate,
      r.total_fee, coalesce(fb.balance, 0)::bigint as balance, coalesce(fb.charged - fb.discounted - fb.balance, 0)::bigint as paid,
      (r.expected_end_date - ${q.today}::date) as days_left,
      ${stageSql} as stage, rq.id as request_id, rq.requested_at::text as requested_at, rb.name as requested_by,
      rq.fee_cleared_at::text as cleared_at, cb.name as cleared_by, rq.rejection_reason, rq.cert_course_title, rq.cert_tools,
      ce.id as certificate_id, ce.cert_no, ce.issued_at::text as issued_at, ce.verification_hash, ib.name as issued_by,
      ce.is_revoked, ce.revoked_reason, ce.revoked_at::text as revoked_at, (ce.locked_at is not null) as locked, ce.print_requested_at::text as print_requested_at, pqb.name as print_requested_by, vb.name as revoked_by, pr.at as printed_at,
      r.status::text as reg_status, el.sessions_total, el.attendance_pct, el.min_attendance_pct, el.capstone_ok, el.syllabus_done, el.syllabus_covered, el.syllabus_total
    ${FROM} where ${filtered}
    order by ${q.list === 'issue' ? sql`(case when ${ready} then 0 when ${pending} then 1 else 2 end),` : sql``} ${q.period ? sql`r.expected_end_date asc,` : sql``} coalesce(ce.issued_at, rq.requested_at, r.created_at) desc
    limit ${LIMIT}`)).rows

  const [c] = (await tx.execute<Record<string, number>>(sql`
    select count(*)::int as total,
      count(*) filter (where ${stageSql} = 'none')::int as none, count(*) filter (where ${stageSql} = 'waiting')::int as waiting,
      count(*) filter (where ${stageSql} = 'approved')::int as approved, count(*) filter (where ${stageSql} = 'rejected')::int as rejected,
      count(*) filter (where ${stageSql} = 'issued')::int as issued, count(*) filter (where ${stageSql} = 'revoked')::int as revoked,
      count(*) filter (where coalesce(fb.balance, 0) > 0)::int as due, count(*) filter (where coalesce(fb.balance, 0) <= 0)::int as clear,
      count(*) filter (where ${ready})::int as ready, count(*) filter (where ${pending})::int as pending
    ${FROM} where ${base}`)).rows
  const [t] = (await tx.execute<Record<string, number>>(sql`
    select count(*)::int as all, count(*) filter (where ${thisMonth})::int as this_month, count(*) filter (where ${nextMonth})::int as next_month
    ${FROM} where ${all}`)).rows
  const num = (v: unknown) => Number(v ?? 0)
  const money = can(actor, 'money', 'registration')

  // The cards: with a search, tab or filter on, counted for exactly what the list shows, next to the number without any
  // (the branch and this list only). One query, both sets.
  let cards: CertDesk['cards']
  if (like || q.period === 'this' || q.period === 'next' || filters.length > 1) {
    const kinds: [CardKey, SQL][] = [
      ['none', sql`${stageSql} = 'none'`], ['waiting', sql`${stageSql} = 'waiting'`], ['approved', sql`${stageSql} = 'approved'`],
      ['issued', sql`${stageSql} = 'issued'`], ['revoked', sql`${stageSql} = 'revoked'`], ['due', sql`coalesce(fb.balance, 0) > 0`], ['ready', ready], ['pending', pending],
    ]
    const scope = sql.join(where.slice(0, 2).concat(q.list === 'issue' ? [sql`${stageSql} in ('issued', 'revoked', 'approved', 'waiting')`] : []), sql` and `)
    const cols = sql.join(kinds.flatMap(([k, cond]) => [
      sql`count(*) filter (where ${filtered} and ${cond})::int as ${sql.identifier(`now_${k}`)}`,
      sql`count(*) filter (where ${cond})::int as ${sql.identifier(`all_${k}`)}`,
    ]), sql`, `)
    const [k] = (await tx.execute<Record<string, number>>(sql`select ${cols} ${FROM} where ${scope}`)).rows
    const pick = (p: 'now' | 'all') => Object.fromEntries(kinds.map(([key]) => [key, num(k?.[`${p}_${key}`])])) as Record<CardKey, number>
    cards = { filtered: pick('now'), all: pick('all') }
  }

  // the courses and departments of the students in this list (branch and list only), for the filters
  const opts = (await tx.execute<{ kind: string; id: string; label: string }>(sql`
    select distinct 'course' as kind, co.id::text as id, co.title as label ${FROM} where ${sql.join(where.slice(0, 2).concat(q.list === 'issue' ? [sql`${stageSql} in ('issued', 'revoked', 'approved', 'waiting')`] : []), sql` and `)} and co.id is not null
    union
    select distinct 'dept', d.id::text, d.name ${FROM} join departments d on d.id = r.department_id where ${sql.join(where.slice(0, 2).concat(q.list === 'issue' ? [sql`${stageSql} in ('issued', 'revoked', 'approved', 'waiting')`] : []), sql` and `)}
    order by 3`)).rows
  const options = { courses: opts.filter((o) => o.kind === 'course').map((o) => ({ id: o.id, title: o.label })), departments: opts.filter((o) => o.kind === 'dept').map((o) => ({ id: o.id, name: o.label })) }

  return {
    feesHidden: !money,
    cards, options,
    total: num(c?.total),
    counts: { none: num(c?.none), waiting: num(c?.waiting), approved: num(c?.approved), rejected: num(c?.rejected), issued: num(c?.issued), revoked: num(c?.revoked), due: num(c?.due), clear: num(c?.clear), ready: num(c?.ready), pending: num(c?.pending), thisMonth: num(t?.this_month), nextMonth: num(t?.next_month), all: num(t?.all) },
    rows: rows.map((r): CertDeskRow => {
      const balance = num(r.balance)
      const blockers: string[] = []
      if (!r.complete) blockers.push(r.expected_end ? `Course runs till ${new Date(`${r.expected_end}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Course end date not set')
      if (r.reg_status === 'on_hold') blockers.push('Registration is on hold')
      if (balance > 0) blockers.push(money ? `Fees: ${inr(balance)} due` : 'Fees pending')
      if (!num(r.sessions_total)) blockers.push('Attendance: no classes recorded')
      else if (num(r.attendance_pct) < num(r.min_attendance_pct)) blockers.push(`Attendance ${num(r.attendance_pct)}% (needs ${num(r.min_attendance_pct)}%)`)
      if (!r.capstone_ok) blockers.push('Capstone project not approved by the trainer')
      if (r.syllabus_done === false) blockers.push(`Syllabus: ${num(r.syllabus_covered)} of ${num(r.syllabus_total)} topics done`)
      return {
        registrationId: String(r.id), regNo: String(r.reg_no), name: String(r.name), phone: String(r.phone ?? ''), course: String(r.course), branch: String(r.branch),
        joined: String(r.joined), expectedEnd: (r.expected_end as string) ?? null, courseComplete: !!r.complete, projectCertificate: !!r.project_certificate,
        daysLeft: r.days_left == null ? null : num(r.days_left),
        // amounts only with "See their fees": otherwise just whether something is due
        totalFee: money ? num(r.total_fee) : 0, paid: money ? num(r.paid) : 0, balance: money ? balance : balance > 0 ? 1 : 0,
        stage: r.stage as CertStage,
        requestId: (r.request_id as string) ?? null, requestedAt: (r.requested_at as string) ?? null, requestedBy: (r.requested_by as string) ?? null,
        clearedAt: (r.cleared_at as string) ?? null, clearedBy: (r.cleared_by as string) ?? null, rejectionReason: (r.rejection_reason as string) ?? null,
        certCourseTitle: (r.cert_course_title as string) ?? null, certTools: (r.cert_tools as string[]) ?? null,
        certificateId: (r.certificate_id as string) ?? null, certNo: (r.cert_no as string) ?? null, issuedAt: (r.issued_at as string) ?? null, verificationHash: (r.verification_hash as string) ?? null,
        issuedBy: (r.issued_by as string) ?? null,
        printedAt: (r.printed_at as string) ?? null,
        locked: !!r.locked,
        printRequest: r.print_requested_at ? { at: String(r.print_requested_at), by: (r.print_requested_by as string) ?? null } : null,
        revoked: r.is_revoked ? { reason: (r.revoked_reason as string) ?? null, at: (r.revoked_at as string) ?? null, by: (r.revoked_by as string) ?? null } : null,
        blockers,
      }
    }),
  }
}
