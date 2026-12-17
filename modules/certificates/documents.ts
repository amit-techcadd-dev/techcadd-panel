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
import { eligibilityOf, withHashJoins } from '@/lib/db/hash-joins'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { dateFormat } from '@/lib/date-format'

const fmtDMY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })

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
  // the branch's students in this list, before any search or filter (the filters' choices and the cards' "all" count these)
  const scope = sql`(${b}::uuid is null or r.branch_id = ${b}::uuid) and r.status in ('active', 'completed', 'on_hold')
    ${q.list === 'issue' ? sql`and ${stageSql} in ('issued', 'revoked', 'approved', 'waiting')` : sql``}`
  const found = like ? sql`(p.first_name || ' ' || coalesce(p.last_name, '') ilike ${like} or p.phone ilike ${like} or r.reg_no ilike ${like})` : sql`true`
  // the course-completion tabs: courses ending this calendar month, next month, or all
  const thisMonth = sql`(r.expected_end_date >= date_trunc('month', ${q.today}::date) and r.expected_end_date < date_trunc('month', ${q.today}::date) + interval '1 month')`
  const nextMonth = sql`(r.expected_end_date >= date_trunc('month', ${q.today}::date) + interval '1 month' and r.expected_end_date < date_trunc('month', ${q.today}::date) + interval '2 months')`
  const inPeriod = q.period === 'this' ? thisMonth : q.period === 'next' ? nextMonth : sql`true`

  const filters: SQL[] = []
  if (q.stage && ['none', 'waiting', 'approved', 'rejected', 'issued', 'revoked'].includes(q.stage)) filters.push(sql`${stageSql} = ${q.stage}`)
  if (q.stage === 'ready') filters.push(ready)
  if (q.stage === 'pending') filters.push(pending)
  if (q.fee === 'due') filters.push(sql`coalesce(fl.balance, 0) > 0`)
  if (q.fee === 'clear') filters.push(sql`coalesce(fl.balance, 0) <= 0`)
  // the issue date as printed (a corrected one, else the day it was issued, India time): only issued certificates match
  const issuedOn = sql`coalesce(ce.issued_on, (ce.issued_at at time zone 'Asia/Kolkata')::date)`
  if (q.from && DAY.test(q.from)) filters.push(sql`ce.id is not null and ${issuedOn} >= ${q.from}::date`)
  if (q.to && DAY.test(q.to)) filters.push(sql`ce.id is not null and ${issuedOn} <= ${q.to}::date`)
  if (q.course && UUID.test(q.course)) filters.push(sql`r.course_id = ${q.course}::uuid`)
  if (q.dept && UUID.test(q.dept)) filters.push(sql`r.department_id = ${q.dept}::uuid`)

  // The list, its counts, the cards and the filters' choices in ONE pass over the branch's students: each table is read
  // once (the latest request, the certificate, the balance of every student), where five queries used to work all of it
  // out again, eligibility included (1.5 s for a branch, 7 s for all). What a row shows is read after, for the rows shown.
  // A missing date or fact counts as "no", as `count(*) filter` and `where` take it.
  const yes = (cond: SQL) => sql`coalesce(${cond}, false)`
  const picked = like || q.period === 'this' || q.period === 'next' || filters.length > 0
  const kinds: [CardKey, SQL][] = [
    ['none', sql`stage = 'none'`], ['waiting', sql`stage = 'waiting'`], ['approved', sql`stage = 'approved'`], ['issued', sql`stage = 'issued'`], ['revoked', sql`stage = 'revoked'`],
    ['due', sql`due`], ['ready', sql`ready`], ['pending', sql`pending`],
  ]
  const n = (as: string, cond: SQL) => sql`count(*) filter (where ${cond})::int as ${sql.identifier(as)}`
  const inBase = sql`found and in_period`
  const [c] = (await withHashJoins(tx, () => tx.execute<Record<string, number> & { ids: string[] | null; courses: { id: string; title: string }[] | null; departments: { id: string; name: string }[] | null }>(sql`
    with s as materialized (
      select r.id, r.course_id, r.department_id, ${stageSql} as stage, coalesce(fl.balance, 0) > 0 as due, ${yes(ready)} as ready, ${yes(pending)} as pending,
        ${yes(found)} as found, ${yes(inPeriod)} as in_period, ${yes(thisMonth)} as this_month, ${yes(nextMonth)} as next_month,
        ${filters.length ? yes(sql`(${sql.join(filters, sql` and `)})`) : sql`true`} as kept,
        r.expected_end_date as ends, coalesce(ce.issued_at, rq.requested_at, r.created_at) as latest
      from registrations r
      join persons p on p.id = r.person_id
      left join (select x.registration_id, sum(x.amount) as balance from fee_ledger x group by 1) fl on fl.registration_id = r.id
      left join (select distinct on (x.registration_id) x.* from certificate_requests x order by x.registration_id, x.requested_at desc, (x.status = 'pending') desc) rq on rq.registration_id = r.id
      left join (select distinct on (x.registration_id) x.* from certificates x order by x.registration_id, x.is_revoked, x.issued_at desc) ce on ce.registration_id = r.id
      where ${scope}
    )
    select ${n('total', inBase)}, ${n('none', sql`${inBase} and stage = 'none'`)}, ${n('waiting', sql`${inBase} and stage = 'waiting'`)}, ${n('approved', sql`${inBase} and stage = 'approved'`)},
      ${n('rejected', sql`${inBase} and stage = 'rejected'`)}, ${n('issued', sql`${inBase} and stage = 'issued'`)}, ${n('revoked', sql`${inBase} and stage = 'revoked'`)},
      ${n('due', sql`${inBase} and due`)}, ${n('clear', sql`${inBase} and not due`)}, ${n('ready', sql`${inBase} and ready`)}, ${n('pending', sql`${inBase} and pending`)},
      ${n('all', sql`found`)}, ${n('this_month', sql`found and this_month`)}, ${n('next_month', sql`found and next_month`)},
      ${sql.join(kinds.flatMap(([k, cond]) => [n(`now_${k}`, sql`${inBase} and kept and ${cond}`), n(`all_${k}`, cond)]), sql`, `)},
      (select array_agg(o.id order by o.nr) from (select id, row_number() over (order by ${q.list === 'issue' ? sql`(case when ready then 0 when pending then 1 else 2 end),` : sql``} ${q.period ? sql`ends asc,` : sql``} latest desc, id) as nr
        from s where ${inBase} and kept order by nr limit ${LIMIT}) o) as ids,
      (select json_agg(json_build_object('id', co.id, 'title', co.title) order by co.title, co.id) from courses co where co.id in (select course_id from s)) as courses,
      (select json_agg(json_build_object('id', d.id, 'name', d.name) order by d.name, d.id) from departments d where d.id in (select department_id from s)) as departments
    from s`))).rows
  const ids = `{${(c?.ids ?? []).join(',')}}`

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
    from registrations r
    join persons p on p.id = r.person_id
    join branches br on br.id = r.branch_id
    left join courses co on co.id = r.course_id
    left join lateral (select v.* from v_fee_balance v where v.registration_id = r.id offset 0) fb on true
    ${eligibilityOf('el')}
    left join lateral (select x.* from certificate_requests x where x.registration_id = r.id order by x.requested_at desc, (x.status = 'pending') desc limit 1) rq on true
    left join users rb on rb.id = rq.requested_by
    left join users cb on cb.id = rq.fee_cleared_by
    left join lateral (select x.* from certificates x where x.registration_id = r.id order by x.is_revoked, x.issued_at desc limit 1) ce on true
    left join users vb on vb.id = ce.revoked_by
    left join users ib on ib.id = ce.issued_by
    left join users pqb on pqb.id = ce.print_requested_by
    left join lateral (select max(x.printed_at)::text as at from certificate_prints x where x.certificate_id = ce.id and x.kind = 'course') pr on true
    where r.id = any(${ids}::uuid[]) order by array_position(${ids}::uuid[], r.id)`)).rows

  const num = (v: unknown) => Number(v ?? 0)
  const money = can(actor, 'money', 'registration')

  // The cards: with a search, tab or filter on, counted for exactly what the list shows, next to the number without any
  // (the branch and this list only).
  const pick = (p: 'now' | 'all') => Object.fromEntries(kinds.map(([key]) => [key, num(c?.[`${p}_${key}`])])) as Record<CardKey, number>
  const cards: CertDesk['cards'] = picked ? { filtered: pick('now'), all: pick('all') } : undefined
  // the courses and departments of the students in this list (branch and list only), for the filters
  const options = { courses: c?.courses ?? [], departments: c?.departments ?? [] }

  return {
    feesHidden: !money,
    cards, options,
    total: num(c?.total),
    counts: { none: num(c?.none), waiting: num(c?.waiting), approved: num(c?.approved), rejected: num(c?.rejected), issued: num(c?.issued), revoked: num(c?.revoked), due: num(c?.due), clear: num(c?.clear), ready: num(c?.ready), pending: num(c?.pending), thisMonth: num(c?.this_month), nextMonth: num(c?.next_month), all: num(c?.all) },
    rows: rows.map((r): CertDeskRow => {
      const balance = num(r.balance)
      const blockers: string[] = []
      if (!r.complete) blockers.push(r.expected_end ? `Course runs till ${fmtDMY(new Date(`${r.expected_end}T00:00:00`))}` : 'Course end date not set')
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
