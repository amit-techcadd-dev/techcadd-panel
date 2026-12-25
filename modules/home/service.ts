// "My day": what a signed-in person should act on, built from THEIR permissions (so it follows their roles, and a
// person with several roles sees every matching section). RLS keeps every number inside their branch / their leads.
import { trainerAskCounts } from '@/modules/academics/trainer-asks'
import { trainerChangeCount } from '@/modules/academics/trainer-change'
import { sql } from 'drizzle-orm'
import { can } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { canAnswerTickets, escalateOverdue } from '@/modules/support/service'
import { escalatedToMe } from '@/modules/overdues/service'
import { NOT_TRANSFERRED_IN } from '@/lib/report-filters'
import { waitingToPrint } from '@/modules/certificates/printing'
import { budgetStatus } from '@/modules/expenses/budgets'
import { lowRatingsToday } from '@/modules/academics/class-ratings'
import { pendingReturns } from '@/modules/leads/rm'
import { myTaskCounts } from '@/modules/hr/tasks'
import { waitingCorrections } from '@/modules/hr/corrections'
import { onlineOnly, studentCounts } from '@/modules/academics/trainer-board'
import { todayIST } from '@/lib/ist'

export type HomeTile = { label: string; value: string; tone: 'blue' | 'amber' | 'green' | 'violet' | 'red'; goTo: string }
/** teaching: shown on the dashboard by the teaching panel instead (the bell still counts it) */
export type HomeSection = { title: string; tiles: HomeTile[]; teaching?: boolean }

/** One line in the bell: something waiting for this person, how many, and the page that deals with it. */
export type Alert = { label: string; count: number; tone: 'amber' | 'red'; goTo: string }

/** The bell: every "My day" count that needs action (amber / red and not zero), plus call follow-ups that are due. */
export async function myAlerts(tx: Tx, actor: Actor): Promise<Alert[]> {
  const out: Alert[] = []
  if (can(actor, 'read', 'call')) {
    const all = actor.role === 'super_admin' && !actor.branchId
    const r = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from calls
      where follow_up_date <= current_date and enquiry_id is null and coalesce(status, '') <> 'Dead lead' and (${all} or branch_id = ${actor.branchId})`)).rows[0]
    if (Number(r?.n ?? 0) > 0) out.push({ label: 'Random-call follow-ups due today / overdue', count: Number(r.n), tone: 'amber', goTo: 'Random Call' })
  }
  if (can(actor, 'update', 'setting')) {
    // head office: IPs the sign-in ladder blocked in the last day
    const r = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from ip_rules where kind = 'block' and auto and created_at > now() - interval '24 hours'`)).rows[0]
    if (Number(r?.n ?? 0) > 0) out.push({ label: 'IPs blocked for too many wrong passwords (last 24 h)', count: Number(r.n), tone: 'red', goTo: 'Sign-in Security' })
  }
  // HR: tasks given to this person, and leave applications waiting for whoever approves them
  if (actor.role !== 'student') {
    const t = await myTaskCounts(tx, actor)
    if (t.overdue) out.push({ label: 'Your tasks past their due date', count: t.overdue, tone: 'red', goTo: 'Tasks' })
    if (t.open - t.overdue > 0) out.push({ label: 'Tasks given to you, not done yet', count: t.open - t.overdue, tone: 'amber', goTo: 'Tasks' })
  }
  if (can(actor, 'approve', 'staff')) {
    const all = actor.role === 'super_admin' && !actor.branchId
    const r = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from hr_leaves where status = 'pending' and user_id <> ${actor.userId} and (${all} or branch_id = ${actor.branchId})`)).rows[0]
    if (Number(r?.n ?? 0) > 0) out.push({ label: 'Leave applications waiting for approval', count: Number(r.n), tone: 'amber', goTo: 'Leaves' })
  }
  if (can(actor, 'correct', 'staff')) {
    const n = await waitingCorrections(tx, actor)
    if (n > 0) out.push({ label: 'Attendance corrections waiting', count: n, tone: 'amber', goTo: 'Staff Attendance' })
  }
  // overdue leads / fees that have climbed to this person (branch manager, head office)
  // the RM team: counselors asking for a lead back
  const back = await pendingReturns(tx, actor)
  if (back) out.push({ label: 'Counselors asking for a lead back (RM team)', count: back, tone: 'amber', goTo: 'Transferred Leads' })
  // counselors: students a telecaller / the RM team asked to have registered (Leads → Registration requests)
  if (can(actor, 'create', 'registration') && can(actor, 'read', 'enquiry')) {
    const r = (await tx.execute<{ n: number; mine: number }>(sql`select count(*)::int as n, count(*) filter (where e.reg_request_to = ${actor.userId}::uuid)::int as mine
      from enquiries e where e.reg_request_at is not null and e.status <> 'dead' and not exists (select 1 from registrations r where r.enquiry_id = e.id)
        and (${actor.branchId ?? null}::uuid is null or e.branch_id = ${actor.branchId ?? null}::uuid)`)).rows[0]
    if (Number(r?.n ?? 0) > 0) out.push({ label: `Registration requests from telecallers${Number(r.mine) ? ` (${r.mine} to you)` : ''}`, count: Number(r.n), tone: 'red', goTo: 'Leads' })
  }
  // trainers' requests: a student's new class time (the counselor), "course complete" (the academic manager and the counselor)
  if (can(actor, 'update', 'registration') || can(actor, 'all', 'batch')) {
    const a = await trainerAskCounts(tx, actor)
    if (a.time) out.push({ label: 'New class times asked by trainers', count: a.time, tone: 'amber', goTo: 'Trainer Requests' })
    if (a.complete) out.push({ label: 'Students whose course the trainer says is complete', count: a.complete, tone: 'amber', goTo: 'Trainer Requests' })
  }
  const moves = await trainerChangeCount(tx, actor)
  if (moves) out.push({ label: 'Trainer changes asked for students', count: moves, tone: 'amber', goTo: 'Trainer Requests' })
  const up = await escalatedToMe(tx, actor)
  if (up.leads) out.push({ label: 'Overdue leads escalated to you', count: up.leads, tone: 'red', goTo: 'Overdues' })
  if (up.fees) out.push({ label: 'Overdue fees escalated to you', count: up.fees, tone: 'red', goTo: 'Overdues' })
  for (const t of (await myHome(tx, actor)).flatMap((s) => s.tiles)) {
    if ((t.tone === 'amber' || t.tone === 'red') && /^\d+$/.test(t.value) && Number(t.value) > 0) out.push({ label: t.label, count: Number(t.value), tone: t.tone, goTo: t.goTo })
  }
  return out
}

const inr = (paise: number) => '₹' + Math.round(paise / 100).toLocaleString('en-IN')

export async function myHome(tx: Tx, actor: Actor): Promise<HomeSection[]> {
  const one = async (q: ReturnType<typeof sql>) => (await tx.execute<Record<string, number>>(q)).rows[0] ?? {}
  const n = (v: unknown) => Number(v ?? 0)
  const out: HomeSection[] = []

  // the academic managers, first: their students (the Online Academic Manager: online students of every branch)
  if (can(actor, 'details', 'batch')) {
    const c = await studentCounts(tx, actor)
    out.push({ title: onlineOnly(actor) ? 'Online students and my batches' : 'Students', teaching: true, tiles: [
      // the Online Academic Manager's total holds their own classroom batch too: the Students list shows the same students
      { label: 'Total students', value: String(c.total), tone: 'blue', goTo: onlineOnly(actor) ? 'Students' : 'Trainers' },
      { label: 'Active students', value: String(c.active), tone: 'green', goTo: onlineOnly(actor) ? 'Students' : 'Trainers' },
      { label: 'Online students', value: String(c.online), tone: 'violet', goTo: 'Trainers' },
      { label: 'On hold', value: String(c.hold), tone: 'violet', goTo: 'Trainers' },
      { label: 'Class taken this month', value: String(c.taking), tone: 'green', goTo: 'Trainers' },
      { label: 'Trainers', value: String(c.trainers), tone: 'blue', goTo: 'Trainers' },
    ] })
  }

  // class ratings: today's classes students rated under 4 stars (branch manager and head office)
  if (can(actor, 'read', 'classrating')) {
    const low = await lowRatingsToday(tx, actor)
    out.push({ title: 'Class ratings', tiles: [{ label: 'Classes rated under 4 stars today', value: String(low), tone: low ? 'red' : 'green', goTo: 'Class Ratings' }] })
  }

  // the help desk comes first (head office sees every branch's questions; a branch, its own)
  if (canAnswerTickets(actor)) {
    await escalateOverdue(tx)
    const r = await one(sql`select count(*) filter (where status = 'open')::int as waiting, count(*) filter (where status = 'answered')::int as answered,
        count(*) filter (where status = 'open' and due_at < now())::int as overdue, count(*) filter (where status <> 'closed' and escalation_level > 0)::int as escalated
      from support_tickets where (${actor.role === 'super_admin' && !actor.branchId} or branch_id = ${actor.branchId}) and (${actor.role === 'super_admin'} or not to_head_office)`)
    out.push({ title: 'Help desk', tiles: [
      { label: 'Tickets waiting for a reply', value: String(n(r.waiting)), tone: n(r.waiting) ? 'red' : 'green', goTo: 'Help Desk' },
      { label: 'Past their reply time (SLA)', value: String(n(r.overdue)), tone: n(r.overdue) ? 'red' : 'green', goTo: 'Help Desk' },
      { label: 'Escalated', value: String(n(r.escalated)), tone: n(r.escalated) ? 'red' : 'green', goTo: 'Help Desk' },
      { label: 'Answered, waiting on the other side', value: String(n(r.answered)), tone: 'blue', goTo: 'Help Desk' },
    ] })
  }

  // every staff member: tickets given to them, and their own tickets that got an answer
  {
    const r = await one(sql`select count(*) filter (where assigned_to = ${actor.userId} and status = 'open')::int as mine,
        count(*) filter (where created_by = ${actor.userId} and kind = 'internal' and status = 'answered')::int as answered
      from support_tickets where assigned_to = ${actor.userId} or (created_by = ${actor.userId} and kind = 'internal')`)
    if (n(r.mine) || n(r.answered)) out.push({ title: 'My tickets', tiles: [
      { label: 'Given to me, waiting for my reply', value: String(n(r.mine)), tone: n(r.mine) ? 'red' : 'green', goTo: 'My Tickets' },
      { label: 'My tickets answered', value: String(n(r.answered)), tone: 'blue', goTo: 'My Tickets' },
    ] })
  }

  // expense budgets this month: categories past their budget, or at 80% and more (whoever sees expenses)
  if (actor.role !== 'student' && can(actor, 'read', 'expense')) {
    const b = await budgetStatus(tx, actor, { branchId: actor.role === 'super_admin' && actor.branchId ? actor.branchId : undefined })
    const over = b.filter((x) => x.state === 'over').length, near = b.filter((x) => x.state === 'near').length
    if (over || near) out.push({ title: 'Expense budgets', tiles: [
      { label: 'Categories over budget this month', value: String(over), tone: over ? 'red' : 'green', goTo: 'Expenses' },
      { label: 'Categories at 80% of budget or more', value: String(near), tone: near ? 'amber' : 'green', goTo: 'Expenses' },
    ] })
  }

  // whoever approves the syllabus (head office): changes the branches sent, waiting for approval
  if (can(actor, 'approve', 'teaching')) {
    const r = await one(sql`select count(*)::int as n from syllabus_changes where status = 'pending'`)
    if (n(r.n)) out.push({ title: 'Syllabus', tiles: [{ label: 'Syllabus changes waiting for approval', value: String(n(r.n)), tone: 'red', goTo: 'Courses' }] })
  }

  if (can(actor, 'read', 'lead')) {
    const r = await one(sql`select count(*) filter (where status not in ('joined', 'dead'))::int as open,
        count(*) filter (where status not in ('joined', 'dead') and next_follow_up <= current_date)::int as due
      from enquiries where assigned_to = ${actor.userId}`)
    out.push({ title: 'My leads', tiles: [
      { label: 'Open leads assigned to me', value: String(n(r.open)), tone: 'blue', goTo: 'My Leads' },
      { label: 'Call back today / overdue', value: String(n(r.due)), tone: n(r.due) ? 'amber' : 'green', goTo: 'My Leads' },
    ] })
  }
  if (can(actor, 'read', 'enquiry')) {
    const r = await one(sql`select count(*) filter (where created_at::date = current_date)::int as today,
        count(*) filter (where next_follow_up <= current_date and status not in ('joined', 'dead'))::int as due,
        count(*) filter (where status = 'new')::int as untouched
      from enquiries where ${actor.role === 'super_admin' && !actor.branchId} or branch_id = ${actor.branchId}`)
    out.push({ title: 'Enquiries', tiles: [
      { label: 'New enquiries today', value: String(n(r.today)), tone: 'violet', goTo: 'Enquiry' },
      { label: 'Follow-ups due today / overdue', value: String(n(r.due)), tone: n(r.due) ? 'amber' : 'green', goTo: 'Enquiry Update' },
      { label: 'Not contacted yet', value: String(n(r.untouched)), tone: n(r.untouched) ? 'red' : 'green', goTo: 'Enquiry' },
    ] })
  }
  if (can(actor, 'create', 'registration')) {
    // on the registration date (back-dated: in that month), India time
    const r = await one(sql`select count(*) filter (where enrollment_date = (now() at time zone 'Asia/Kolkata')::date)::int as today,
        count(*) filter (where date_trunc('month', enrollment_date) = date_trunc('month', (now() at time zone 'Asia/Kolkata')::date))::int as month
      from registrations r where (${actor.role === 'super_admin' && !actor.branchId} or branch_id = ${actor.branchId}) and ${NOT_TRANSFERRED_IN}`)
    out.push({ title: 'Admissions', tiles: [
      { label: 'Admissions today', value: String(n(r.today)), tone: 'green', goTo: 'Registration' },
      { label: 'Admissions this month', value: String(n(r.month)), tone: 'blue', goTo: 'Registration' },
    ] })
  }
  if (can(actor, 'read', 'fee')) {
    const r = await one(sql`
      with owed as (select coalesce(sum(v.balance) filter (where v.balance > 0 and rg.status <> 'discontinued'), 0)::bigint as pending,
          coalesce(sum(v.balance) filter (where v.balance > 0 and rg.status = 'discontinued'), 0)::bigint as dead
        from v_fee_balance v join registrations rg on rg.id = v.registration_id where ${actor.role === 'super_admin' && !actor.branchId} or v.branch_id = ${actor.branchId})
      select
        (select coalesce(sum(amount), 0) from v_live_payments where paid_at::date = current_date
           and (${actor.role === 'super_admin' && !actor.branchId} or branch_id = ${actor.branchId}))::bigint as today,
        (select count(*) from v_dues where days_overdue > 0 and registration_id in (select id from registrations where status in ('active', 'on_hold')) and (${actor.role === 'super_admin' && !actor.branchId} or branch_id = ${actor.branchId}))::int as overdue,
        (select pending from owed) as pending, (select dead from owed) as dead`)
    out.push({ title: 'Fees', tiles: [
      { label: 'Collected today', value: inr(n(r.today)), tone: 'green', goTo: 'Fees' },
      { label: 'Installments overdue', value: String(n(r.overdue)), tone: n(r.overdue) ? 'red' : 'green', goTo: 'Fees' },
      { label: 'Pending dues (live students)', value: inr(n(r.pending)), tone: 'amber', goTo: 'Fees' },
      { label: 'Dead fees (discontinued)', value: inr(n(r.dead)), tone: 'red', goTo: 'Fees' },
    ] })
  }
  const certTiles: HomeTile[] = []
  if (can(actor, 'clear', 'certificate')) {
    const r = await one(sql`select count(*)::int as n from certificate_requests where status = 'pending' and fee_cleared_at is null`)
    certTiles.push({ label: 'Waiting for fee clearance', value: String(n(r.n)), tone: n(r.n) ? 'amber' : 'green', goTo: 'Certificate Requests' })
  }
  if (can(actor, 'approve', 'certificate')) {
    const r = await one(sql`select count(*)::int as n from certificate_requests where status = 'pending' and fee_cleared_at is not null`)
    certTiles.push({ label: 'Fees cleared, ready to issue', value: String(n(r.n)), tone: n(r.n) ? 'violet' : 'green', goTo: 'Issue Certificate' })
  }
  if (can(actor, 'update', 'printing')) {
    const w = await waitingToPrint(tx)
    certTiles.push({ label: 'Issued, waiting to be printed', value: String(w), tone: w ? 'amber' : 'green', goTo: 'Print Certificates' })
  }
  if (certTiles.length) out.push({ title: 'Certificates', tiles: certTiles })
  if (can(actor, 'read', 'teaching')) {
    const own = !can(actor, 'all', 'batch')
    // today in India; the Online Academic Manager: the online batches and their own classes (not the branch's classroom ones)
    const day = todayIST(), online = onlineOnly(actor)
    const r = await one(sql`select count(*)::int as today,
        count(*) filter (where not exists (select 1 from class_sessions s where s.batch_id = b.id and s.session_date = ${day}::date))::int as unmarked
      from batches b where b.is_active and b.deleted_at is null and extract(isodow from ${day}::date)::int = any(coalesce(b.days, '{}'))
        and (${!own} or b.trainer_id = ${actor.userId}) and (${!online} or b.is_online or b.trainer_id = ${actor.userId})`)
    const h = await one(sql`select count(*)::int as n from help_requests q where q.status = 'open'
      and not exists (select 1 from help_offers o where o.request_id = q.id and o.trainer_id = ${actor.userId})`)
    out.push({ title: own ? 'My classes' : 'Classes', teaching: true, tiles: [
      { label: 'Students asking trainers for help', value: String(n(h.n)), tone: n(h.n) ? 'amber' : 'green', goTo: 'Project Help' },
      { label: 'Classes today', value: String(n(r.today)), tone: 'blue', goTo: 'My Classes' },
      { label: 'Attendance not marked yet', value: String(n(r.unmarked)), tone: n(r.unmarked) ? 'amber' : 'green', goTo: 'My Classes' },
    ] })
  }
  return out
}
