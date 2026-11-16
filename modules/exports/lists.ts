import 'server-only'
// Every list the panel can download (Excel, CSV, PDF): its columns and how its rows are read. The rows come from the
// SAME functions as the screen, with the screen's search, filters, date range and sort, so a download is exactly what
// the list shows — all pages of it (up to MAX_ROWS). Who may download a list: who may open its page AND has its
// "Download" tick (`perm`); money and personal columns follow the same ticks as on the screen.
import type { ModuleKey } from '@/lib/panel/modules'
import { can, type Action, type Resource } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import type { ListQuery } from '@/lib/list-query'
import type { Cell, Column } from '@/lib/export/formats'
import { listLogs } from '@/modules/audit/service'
import { listCallsPage, listEnquiries } from '@/modules/enquiries/service'
import { listRegistrations } from '@/modules/registrations/service'
import { listFeesPage } from '@/modules/fees/service'
import { certificatePage } from '@/modules/certificates/service'
import { listCourses } from '@/modules/catalog/service'
import { listUsers } from '@/modules/users/service'
import { listTransfers } from '@/modules/registrations/transfer'
import { listTickets, categoryLabel } from '@/modules/support/service'
import { leaderboards } from '@/modules/reports/leaderboards'
import { listWebLeads } from '@/modules/web-leads/service'
import { getEvent } from '@/modules/events/service'
import { todayIST } from '@/lib/ist'
import { expenseExportRows } from '@/modules/expenses/service'
import { allPayouts, listB2bLeads, listPartners } from '@/modules/b2b/service'
import { LEAD_SOURCES, listCollegeLeads } from '@/modules/college-leads/service'
import { BOOKING_STATUS, ACTIVITIES, listBookings, listColleges } from '@/modules/campus/service'

export const MAX_ROWS = 10000
/** `ids`: only these rows of the list (the rows ticked on the screen); lists with `byIds` honour it. */
type Def = { title: string; module: ModuleKey; perm: [Action, Resource]; columns: Column[]; byIds?: true; rows: (tx: Tx, actor: Actor, q: ListQuery, ids?: ReadonlySet<string>) => Promise<Cell[][]> }
/** Keeps a row when no rows were ticked, or this one was. */
const picked = (ids: ReadonlySet<string> | undefined, id: string) => !ids || ids.has(id)
const T = (label: string, width?: number): Column => ({ label, width })
const M = (label: string): Column => ({ label, kind: 'money' })
const D = (label: string): Column => ({ label, kind: 'date' })
const DT = (label: string): Column => ({ label, kind: 'datetime' })
const N = (label: string): Column => ({ label, kind: 'number' })
const yes = (b: unknown) => (b ? 'Yes' : 'No')
const word = (s: unknown) => (s == null ? '' : String(s).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()))

// leads / enquiries share one shape
type Enq = Awaited<ReturnType<typeof listEnquiries>>['rows'][number]
const ENQ_COLUMNS = [T('Enquiry no.'), DT('Added'), T('Name'), T('Phone'), T('Course / department'), T('Source'), T('Status'), N('Interest %'), D('Next follow-up'), T('Staff'), M('Fee'), T('Registration no.'), T('Location'), T('Category')]
const enqRow = (r: Enq): Cell[] => [r.enquiryNo, String(r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt), r.name, r.phone, r.course ?? r.department, r.source, word(r.status), r.interestPct, r.nextFollowUp, r.staff, r.fee, r.regNo, r.location, r.category]
const enquiries = (visited: boolean | undefined, mine = false) => async (tx: Tx, actor: Actor, query: ListQuery, ids?: ReadonlySet<string>) =>
  (await listEnquiries(tx, actor, { query, visited, mine, limit: MAX_ROWS, offset: 0 })).rows.filter((r) => picked(ids, r.id)).map(enqRow)

export const EXPORTS: Record<string, Def> = {
  enquiries: { title: 'Visited enquiries', module: 'Enquiry', perm: ['export', 'enquiry'], byIds: true, columns: ENQ_COLUMNS, rows: enquiries(true) },
  leads: { title: 'Leads', module: 'Leads', perm: ['export', 'enquiry'], byIds: true, columns: ENQ_COLUMNS, rows: enquiries(false) },
  'my-leads': { title: 'My leads', module: 'My Leads', perm: ['export', 'enquiry'], byIds: true, columns: ENQ_COLUMNS, rows: enquiries(undefined, true) },
  'enquiry-update': { title: 'All enquiries', module: 'Enquiry Update', perm: ['export', 'enquiry'], byIds: true, columns: ENQ_COLUMNS, rows: enquiries(undefined) },
  calls: {
    title: 'Random calls', module: 'Random Call', perm: ['export', 'call'], byIds: true,
    columns: [DT('Called at'), T('Name'), T('Phone'), T('Alternate no.'), T('Course / department'), T('Status'), N('Interest %'), D('Follow-up date'), T('Received by'), T('Branch'), N('Follow-ups'), T('Remarks')],
    rows: async (tx, actor, query, ids) => (await listCallsPage(tx, actor, { query, limit: MAX_ROWS, offset: 0 })).rows.filter((r) => picked(ids, r.id)).map((r) => [
      r.calledAt instanceof Date ? r.calledAt.toISOString() : String(r.calledAt), r.name, r.phone, r.altPhone, r.course ?? r.department, r.status, r.interestPct, r.followUpDate, r.receivedBy, r.branchName, r.followUps, r.callRemark ?? r.remarks]),
  },
  registrations: {
    title: 'Registrations', module: 'Registration', perm: ['export', 'registration'], byIds: true,
    columns: [T('Registration no.'), T('Name'), T('Phone'), T('Course'), T('Department'), T('Mode'), D('Enrolled'), D('Joining'), D('Expected end'), T('Status'), M('Total fee'), M('Paid')],
    rows: async (tx, actor, query, ids) => (await listRegistrations(tx, actor, { query, limit: MAX_ROWS, offset: 0 })).rows.filter((r) => picked(ids, r.id)).map((r) => [
      r.regNo, r.name, r.phone, r.course, r.department, r.mode, String(r.enrollmentDate), r.joiningDate, r.expectedEndDate, word(r.status), r.totalFee, r.settled]),
  },
  fees: {
    title: 'Fees', module: 'Fees', perm: ['export', 'fee'], byIds: true,
    columns: [T('Registration no.'), T('Name'), T('Phone'), T('Course'), T('Status'), M('Total fee'), M('Discount'), M('Paid'), M('Balance'), D('Next due'), M('Next due amount'), N('Days overdue'), N('Installments to come')],
    rows: async (tx, actor, query, ids) => (await listFeesPage(tx, actor, { query, limit: MAX_ROWS, offset: 0 })).rows.filter((r) => picked(ids, r.registrationId)).map((r) => [
      r.regNo, r.name, r.phone, r.course, word(r.status), r.charged - r.discounted, r.discounted, r.paid, r.balance, r.nextDue, r.nextDueAmount, r.daysOverdue || null, r.scheduled]),
  },
  students: {
    title: 'Students', module: 'Students', perm: ['export', 'certificate'],
    columns: [T('Registration no.'), T('Name'), T('Course'), D('Joined'), D('Ends'), M('Fee balance'), N('Attendance %'), T('Capstone'), T('Certificate ready'), T('Certificate no.'), T('Certificate request'), T('E-mail')],
    rows: async (tx, actor, query) => (await certificatePage(tx, actor, { query, limit: MAX_ROWS, offset: 0 })).rows.map((r) => [
      r.regNo, r.name, r.course, r.joined, r.ends, r.eligibility.feeBalance, Math.round(r.eligibility.attendancePct), r.eligibility.capstoneOk ? 'Approved' : 'Not yet', yes(r.eligibility.eligible),
      r.certNo ? `${r.certNo}${r.revoked ? ' (revoked)' : ''}` : '', word(r.requestStatus), r.email]),
  },
  logs: {
    title: 'Activity log', module: 'Logs', perm: ['export', 'audit'],
    columns: [DT('When'), T('By'), T('Branch'), T('What'), T('About'), T('Detail'), T('IP')],
    rows: async (tx, actor, query) => (await listLogs(tx, actor, { query, limit: MAX_ROWS, offset: 0 })).rows.map((r) => [r.at, r.by, r.branch, r.what, r.subject, r.detail, r.ip]),
  },
  courses: {
    title: 'Courses', module: 'Courses', perm: ['export', 'catalog'],
    columns: [T('Course'), T('Department'), M('Fee'), N('Weeks'), N('Syllabus topics'), T('Syllabus PDF'), T('Status'), T('Skills / tools')],
    rows: async (tx, actor) => (await listCourses(tx, actor)).map((r) => [r.title, r.department, r.baseFee, r.durationWeeks, r.topics, yes(r.syllabusFile), word(r.status), r.skills]),
  },
  staff: {
    title: 'Users & staff', module: 'Users & Staff', perm: ['export', 'user'], byIds: true,
    columns: [T('Name'), T('E-mail'), T('Phone'), T('Roles'), T('Branch'), T('Also works in'), T('Active'), DT('Added'), DT('Last sign-in')],
    rows: async (tx, actor, _q, ids) => (await listUsers(tx, actor)).filter((r) => picked(ids, r.id)).map((r) => [
      r.name, r.email, r.phone, r.roles.map((x) => (typeof x === 'string' ? x : (x as { name?: string; key?: string }).name ?? (x as { key?: string }).key ?? '')).join(', '), r.branchName,
      r.alsoBranches.map((b) => b.name).join(', '), yes(r.isActive), r.createdAt, r.lastLoginAt]),
  },
  transfers: {
    title: 'Student transfers', module: 'Transfers', perm: ['export', 'transfer'],
    columns: [T('Student'), T('Phone'), T('Course'), T('From branch'), T('From reg. no.'), T('To branch'), T('To reg. no.'), T('Reason'), M('Balance when asked'), T('Status'), DT('Asked'), T('Asked by'), DT('Decided'), T('Decided by'), T('Note')],
    rows: async (tx, actor) => (await listTransfers(tx, actor)).map((r) => [
      r.name, r.phone, r.course, r.fromBranch, r.fromRegNo, r.toBranch, r.toRegNo, r.reason, r.balance, word(r.status === 'accepted' ? 'transferred' : r.status), r.requestedAt, r.requestedBy, r.decidedAt, r.decidedBy, r.decisionNote]),
  },
  // the screen's website (f.site), state (f.state) and search
  'web-leads': {
    title: 'Website leads', module: 'Web Leads', perm: ['export', 'weblead'], byIds: true,
    columns: [DT('Received'), T('Name'), T('Phone'), T('E-mail'), T('Course'), T('Location'), T('Message', 40), T('Website'), T('Page'), T('Branch'), T('Sent to the branch'), T('Lead no.'), T('Not made a lead because')],
    rows: async (tx, actor, q, ids) => (await listWebLeads(tx, actor, { site: q.f?.site || undefined, state: q.f?.state || undefined, q: q.q, limit: MAX_ROWS, max: MAX_ROWS })).rows.filter((r) => picked(ids, r.id)).map((r) => [
      r.submittedAt, r.name, r.phone, r.email, r.course, r.location, r.message, r.siteHost, r.sourceUrl, r.branchName, r.matchedBy === 'location' ? 'By place' : r.matchedBy === 'manual' ? 'By head office' : r.matchedBy ? 'By its website' : '', r.enquiryNo, r.problem]),
  },
  // the screen's college (f.college), source, quiz result, state and search
  'college-leads': {
    title: 'College leads', module: 'College Leads', perm: ['export', 'collegelead'], byIds: true,
    columns: [DT('Received'), T('Name'), T('Phone'), T('E-mail'), T('College'), T('Site'), T('Came from'), T('Event'), N('Quiz score'), N('Out of'), T('Passed'), T('Course'), T('Department'), T('Year'), T('Location'), T('Branch'), T('Lead no.'), T('Not made a lead because')],
    rows: async (tx, actor, q, ids) => (await listCollegeLeads(tx, actor, { college: q.f?.college || undefined, source: q.f?.source || undefined, quiz: q.f?.quiz || undefined, state: q.f?.state || undefined, q: q.q, limit: MAX_ROWS, max: MAX_ROWS })).rows.filter((r) => picked(ids, r.id)).map((r) => [
      r.createdAt, r.name, r.phone, r.email, r.collegeName, r.siteHost, LEAD_SOURCES[r.source], r.eventTitle, r.quizScore, r.quizTotal, r.quizPassed == null ? '' : yes(r.quizPassed), r.course, r.department, r.yearOfStudy, r.location, r.branchName, r.enquiryNo, r.problem]),
  },
  'campus-bookings': {
    title: 'Campus bookings', module: 'Campus Connect', perm: ['export', 'campus'],
    columns: [T('Booking no.'), T('College'), T('Contact'), T('Phone'), T('Activity'), T('Topic'), T('Status'), D('Preferred date'), D('Confirmed date'), T('Branch'), T('Team'), N('Expected'), N('Attended'), N('Rating')],
    rows: async (_tx, actor, q) => (await listBookings(actor, { status: q.f?.status })).map((b) => [b.bookingNo, b.college, b.contact, b.contactPhone, ACTIVITIES[b.activity].label, b.topic ?? b.programme, BOOKING_STATUS[b.status], b.preferredDate, b.confirmedDate, b.branch, b.assigned, b.expectedStrength, b.studentsAttended, b.rating]),
  },
  'campus-colleges': {
    title: 'Colleges', module: 'Campus Connect', perm: ['export', 'campus'],
    columns: [T('College'), T('Site'), T('City'), T('University'), T('Status'), T('Branch'), T('Relationship manager'), N('Contacts'), N('Bookings'), N('Completed'), N('Students reached'), N('Rating'), N('College leads'), N('Score'), T('Tier')],
    rows: async (_tx, actor) => (await listColleges(actor)).map((c) => [c.name, c.siteHost, c.city, c.university, c.status, c.branch, c.manager, c.contacts, c.bookings, c.completed, c.students, c.rating, c.leads, c.score, c.tier]),
  },
  // one event's participants (f.event)
  'event-participants': {
    title: 'Event participants', module: 'Seminars & Workshops', perm: ['export', 'event'],
    columns: [T('Name'), T('E-mail'), T('Mobile'), T('College / company'), N('Score'), N('Out of'), T('Passed'), T('Certificate no.'), DT('Certificate e-mailed'), T('E-mail problem'), DT('Signed up')],
    rows: async (tx, actor, q) => {
      const ev = /^[0-9a-f-]{36}$/i.test(q.f?.event ?? '') ? await getEvent(tx, actor, q.f!.event!) : null
      if (!ev) return []
      return ev.participants.map((p) => [p.name, p.email, p.mobile, p.organisation, p.score, p.total, p.passed == null ? '' : yes(p.passed), p.certNo, p.mailedAt, p.mailError, p.createdAt])
    },
  },
  // the screen's period (from / to, this month when none), branch (f.branch, head office), category (f.category) and search
  expenses: {
    title: 'Expenses', module: 'Expenses', perm: ['export', 'expense'],
    columns: [D('Date'), T('Category'), T('Branch'), M('Amount'), T('Paid to'), T('Mode'), T('Remark', 40), N('Proof files'), T('Added by'), DT('Added')],
    rows: async (tx, actor, q) => {
      const t = todayIST()
      const from = q.from || `${t.slice(0, 8)}01`, to = q.to || t
      return (await expenseExportRows(tx, actor, { from, to: to < from ? from : to, branchId: actor.role === 'super_admin' ? q.f?.branch || null : null, categoryId: q.f?.category || null, q: q.q }, MAX_ROWS)).map((r) => [
        r.spentOn, r.category, r.branch ?? 'Head office', r.amount, r.paidTo, r.mode, r.remark, r.files.length, r.createdBy, r.createdAt])
    },
  },
  // B2B: the leads (the inbox's state filter f.state and search), the partners with their figures, every payout
  'b2b-leads': {
    title: 'B2B leads', module: 'B2B Partners', perm: ['export', 'b2b'],
    columns: [DT('Received'), T('Partner'), T('Name'), T('Phone'), T('E-mail'), T('Course'), T('Qualification'), T('Location'), T('Remarks', 30), N('Commission %'), T('Branch'), T('Lead no.'), T('Status'), D('Next follow-up'), T('Registration no.'), T('Turned down / note')],
    rows: async (tx, actor, q) => (await listB2bLeads(tx, actor, { state: q.f?.state || 'all', q: q.q })).map((r) => [
      r.createdAt, r.partner, r.name, r.phone, r.email, r.course, r.qualification, r.location, r.remarks, r.pct, r.branch ?? (r.rejected ? '' : 'Waiting for a branch'), r.enquiryNo, word(r.status), r.nextFollowUp, r.regNo, r.rejected]),
  },
  'b2b-partners': {
    title: 'B2B partners', module: 'B2B Partners', perm: ['export', 'b2b'],
    columns: [T('Business'), T('Contact person'), T('Phone'), T('E-mail'), T('City'), T('State'), T('GST no.'), N('Commission %'), T('Active'), N('Leads'), N('Waiting'), N('Registered'), M('Fees'), M('Fees paid'), M('Fees pending'), M('Earned'), M('Expected'), M('Paid out'), M('Due now'), DT('Last sign-in')],
    rows: async (tx, actor) => (await listPartners(tx, actor)).map((p) => [
      p.businessName, p.contactPerson, p.phone, p.email, p.city, p.state, p.gstNo, p.commissionPct ?? null, yes(p.isActive), p.figures.leads, p.figures.waiting, p.figures.registered,
      p.figures.fees, p.figures.collected, p.figures.pending, p.figures.earned, p.figures.expected, p.figures.paidOut, p.figures.due, p.lastLoginAt]),
  },
  'b2b-payouts': {
    title: 'B2B payouts', module: 'B2B Partners', perm: ['export', 'b2b'],
    columns: [D('Paid on'), T('For month'), T('Partner'), M('Amount'), T('How'), T('Transaction no.'), T('Note'), T('Proof'), T('Recorded by'), DT('Recorded')],
    rows: async (tx, actor) => (await allPayouts(tx, actor)).map((o) => [o.paid_on, o.for_month, o.partner, Number(o.amount), o.mode, o.txn_ref, o.note, o.proof_name ? 'Yes' : 'No', o.by, new Date(o.created_at).toISOString()]),
  },
  tickets: {
    title: 'Help desk tickets', module: 'Help Desk', perm: ['export', 'helpdesk'],
    columns: [T('Ticket'), T('Type'), T('Subject'), T('About'), T('Raised by'), T('Reg. no.'), T('Branch'), T('Priority'), T('Status'), DT('Reply due'), T('Assigned to'), T('Escalation'), N('Rating'), DT('Raised'), DT('Last update')],
    rows: async (tx, actor) => (await listTickets(tx, actor, { scope: 'desk' })).map((r) => [
      r.ticketNo, r.kind === 'internal' ? 'Staff' : 'Student', r.subject, categoryLabel(r.category), r.student, r.regNo, r.branch, word(r.priority), word(r.status), r.status === 'open' ? r.dueAt : null,
      r.assignedTo?.name, ['', 'Branch manager', 'Head office'][r.escalationLevel], r.rating, r.createdAt, r.updatedAt]),
  },
  // leaderboards: the period comes in the query's date range (this month when none)
  'leaderboard-admissions': {
    title: 'Leaderboard — telecallers & counselors', module: 'Leaderboards', perm: ['export', 'report'],
    columns: [N('Rank'), T('Name'), T('Branch'), N('Leads'), N('Visited'), N('Joined'), N('Conversion %'), N('Follow-ups')],
    rows: async (_tx, actor, q) => ((await leaderboards(actor, period(q), { admissions: seesAdmissions(actor), teaching: false })).admissions ?? []).map((r, i) => [i + 1, r.name, r.branch, r.leads, r.visited, r.joined, r.conversion, r.followUps]),
  },
  'leaderboard-trainers': {
    title: 'Leaderboard — trainers', module: 'Leaderboards', perm: ['export', 'report'],
    columns: [N('Rank'), T('Trainer'), T('Branch'), N('Index'), N('Attendance %'), N('Classes'), N('Test average %'), N('Tests'), N('Syllabus %'), N('Help done'), N('Batches')],
    rows: async (_tx, actor, q) => ((await leaderboards(actor, period(q), { admissions: false, teaching: seesTeaching(actor) })).trainers ?? []).map((r, i) => [i + 1, r.name, r.branch, r.index, r.attendance, r.sessions, r.testAvg, r.tests, r.syllabus, r.helpDone, r.batches]),
  },
  'leaderboard-students': {
    title: 'Leaderboard — students', module: 'Leaderboards', perm: ['export', 'report'],
    columns: [N('Rank'), T('Student'), T('Registration no.'), T('Course'), T('Batch'), T('Branch'), N('Score'), N('Attendance %'), N('Classes'), N('Test average %'), N('Tests')],
    rows: async (_tx, actor, q) => ((await leaderboards(actor, period(q), { admissions: false, teaching: seesTeaching(actor) }, q.f?.batch || null)).students ?? []).map((r, i) => [i + 1, r.name, r.regNo, r.course, r.batch, r.branch, r.score, r.attendance, r.sessions, r.testAvg, r.tests]),
  },
}

/** The same boards the Leaderboards page shows this person. */
export const seesAdmissions = (a: Actor) => can(a, 'read', 'report') || can(a, 'read', 'enquiry') || can(a, 'read', 'lead')
export const seesTeaching = (a: Actor) => can(a, 'read', 'report') || can(a, 'read', 'teaching') || can(a, 'read', 'batch')

function period(q: ListQuery) {
  const today = todayIST()
  const iso = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today ? v : null)
  const from = iso(q.from) ?? today.slice(0, 8) + '01'
  const to = iso(q.to) && iso(q.to)! >= from ? iso(q.to)! : today
  return { from, to }
}
