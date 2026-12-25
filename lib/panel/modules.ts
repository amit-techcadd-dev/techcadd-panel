// The panel's pages: one URL each, and who may open them (by permission, so it follows a person's roles).
import type { Action, Resource } from '@/lib/auth/permissions'

type Ok = (a: Action, r: Resource) => boolean
export type ModuleKey =
  | 'Dashboard' | 'Overdues' | 'My Tickets' | 'My Classes' | 'Class Management' | 'Trainers' | 'Class Ratings' | 'Master Classes' | 'Project Help' | 'Trainer Requests' | 'Random Call' | 'Leads' | 'Web Leads' | 'B2B Partners' | 'Lead Categories' | 'Transferred Leads' | 'Team Progress' | 'Enquiry' | 'Registration' | 'Enquiry Update' | 'My Leads' | 'Lead Distribution' | 'Transfers' | 'Shared Students' | 'Student Requests'
  | 'Fees' | 'Collection' | 'Expenses' | 'Students' | 'Batches' | 'Courses' | 'Reports' | 'Graphs' | 'Compare' | 'Leaderboards' | 'Calendar' | 'Certificate Requests' | 'Issue Certificate' | 'Print Certificates' | 'Internship Requests' | 'Internship Complete' | 'Letter Templates' | 'Seminars & Workshops' | 'Campus Connect' | 'College Leads' | 'Certificate Designs' | 'Course Categories' | 'Help Desk' | 'Announcements' | 'Message Templates' | 'Bulk WhatsApp' | 'Users & Staff' | 'Roles & Permissions' | 'Branches' | 'Logs' | 'Sign-in Security' | 'Recycle Bin' | 'Money Check' | 'Old System Import' | 'Bulk Upload' | 'Settings'
  | 'My HR' | 'My Weekly Report' | 'Tasks' | 'Weekly Reports' | 'Employees' | 'Staff Attendance' | 'Leaves' | 'Payroll' | 'Teams' | 'Face Enrolment' | 'Tablet Requests' | 'Late Rules'

/** Teaching staff (My Classes) holding only a read tick of an admissions area, and none of its working powers: its
 * page stays out of their menu (the tick is there so their own batches' students show; trainers work in My Classes). */
const teachOnly = (ok: Ok, r: Resource, powers: Action[]) => ok('read', 'teaching') && !powers.some((a) => ok(a, r))

/** headOffice: the page works only for the head office login (super admin), whatever ticks a role has: it stays out
 * of everyone else's menu (its ticks are only how head office's own access is described). */
export const MODULES: { key: ModuleKey; path: string; group: string; allowed: (ok: Ok) => boolean; headOffice?: boolean }[] = [
  { key: 'Dashboard', path: '/dashboard', group: 'Overview', allowed: () => true },
  // leads past their follow-up date and fees past their installment date, escalated to the branch manager and head office
  { key: 'Overdues', path: '/overdues', group: 'Overview', allowed: (ok) => ok('read', 'enquiry') || ok('read', 'call') || ok('read', 'fee') },
  // students' questions first, for head office (every branch's tickets) and branch managers only
  { key: 'Help Desk', path: '/help-desk', group: 'Overview', allowed: (ok) => ok('read', 'helpdesk') },
  // every staff member: internal tickets they raised (to the branch manager or head office) and tickets given to them
  { key: 'My Tickets', path: '/my-tickets', group: 'Overview', allowed: () => true },
  // the trainer's own panel, and students' project / study help from every branch
  { key: 'My Classes', path: '/my-classes', group: 'Teaching', allowed: (ok) => ok('read', 'teaching') },
  // the batches other trainers teach, for whoever works on every batch (the academic manager): the same tools as My Classes
  { key: 'Class Management', path: '/class-management', group: 'Teaching', allowed: (ok) => ok('all', 'batch') && (ok('read', 'teaching') || ok('read', 'batch')) },
  // the academic managers: students (total / active / online / on hold / taking classes) and each trainer's students in full
  { key: 'Trainers', path: '/trainers', group: 'Teaching', allowed: (ok) => ok('details', 'batch') },
  { key: 'Class Ratings', path: '/class-ratings', group: 'Teaching', allowed: (ok) => ok('read', 'classrating') },
  // special classes for the students a filter picks (branches, courses, trainers); students book a seat from their portal
  { key: 'Master Classes', path: '/master-classes', group: 'Teaching', allowed: (ok) => ok('read', 'masterclass') },
  { key: 'Project Help', path: '/project-help', group: 'Teaching', allowed: (ok) => ok('read', 'teaching') },
  // what trainers ask about a student: a new class time (the counselor approves) and "course complete" (to the academic manager and the counselor)
  { key: 'Trainer Requests', path: '/trainer-requests', group: 'Teaching', allowed: (ok) => ok('update', 'registration') || ok('all', 'batch') || ok('members', 'batch') || ok('read', 'teaching') },
  { key: 'Random Call', path: '/calls', group: 'Overview', allowed: (ok) => ok('read', 'call') },
  { key: 'Leads', path: '/leads', group: 'Overview', allowed: (ok) => ok('read', 'enquiry') },
  { key: 'Web Leads', path: '/web-leads', group: 'Overview', allowed: (ok) => ok('read', 'weblead') },
  // business partners who send leads for a commission: partners, the B2B inbox, earnings and payouts
  { key: 'B2B Partners', path: '/b2b', group: 'Overview', allowed: (ok) => ok('read', 'b2b') },
  { key: 'Lead Categories', path: '/lead-categories', group: 'Overview', allowed: (ok) => ok('read', 'enquiry') || ok('read', 'call') },
  // calls and leads that went to the RM team (modules/leads/rm.ts): counselors and telecallers of the branch, and the RM team
  { key: 'Transferred Leads', path: '/transferred-leads', group: 'RM Team', allowed: (ok) => ok('read', 'enquiry') || ok('read', 'call') || ok('read', 'lead') },
  { key: 'Team Progress', path: '/team-progress', group: 'RM Team', allowed: (ok) => (ok('read', 'report') && (ok('read', 'enquiry') || ok('read', 'call') || ok('read', 'lead'))) || ok('assign', 'lead') },
  { key: 'My Leads', path: '/my-leads', group: 'Admissions', allowed: (ok) => ok('read', 'lead') },
  { key: 'Lead Distribution', path: '/lead-distribution', group: 'RM Team', allowed: (ok) => ok('assign', 'lead') },
  { key: 'Enquiry', path: '/enquiries', group: 'Admissions', allowed: (ok) => ok('read', 'enquiry') },
  { key: 'Registration', path: '/registrations', group: 'Admissions', allowed: (ok) => ok('read', 'registration') && !teachOnly(ok, 'registration', ['create', 'update', 'complete', 'money', 'details', 'status']) },
  { key: 'Enquiry Update', path: '/enquiries/update', group: 'Admissions', allowed: (ok) => ok('read', 'enquiry') },
  // students moving between branches: asked by the branch they leave, accepted by the branch they go to
  { key: 'Transfers', path: '/transfers', group: 'Admissions', allowed: (ok) => ok('read', 'transfer') && !teachOnly(ok, 'transfer', ['create', 'approve', 'assign']) },
  // students of one branch taking some classes in another: asked by their branch, accepted into a batch by the other
  { key: 'Shared Students', path: '/shared-students', group: 'Admissions', allowed: (ok) => ok('read', 'share') && !teachOnly(ok, 'share', ['create', 'approve', 'assign']) },
  // students coming in from another branch (transferred or shared): the counselor accepts, the academic manager puts them in a trainer's batch
  { key: 'Student Requests', path: '/student-requests', group: 'Admissions', allowed: (ok) => ok('approve', 'transfer') || ok('approve', 'share') || ok('assign', 'transfer') || ok('assign', 'share') },
  // Documents: certificates, from the request to the certificate in the student's hand.
  { key: 'Certificate Requests', path: '/certificate-requests', group: 'Documents', allowed: (ok) => ok('read', 'certificate') && !teachOnly(ok, 'certificate', ['create', 'approve', 'reject', 'clear']) },
  { key: 'Issue Certificate', path: '/issue-certificate', group: 'Documents', allowed: (ok) => ok('read', 'certificate') && !teachOnly(ok, 'certificate', ['create', 'approve', 'reject', 'clear']) },
  // the printing queue: every certificate issued, until it is downloaded to print (the download marks it printed)
  { key: 'Print Certificates', path: '/print-certificates', group: 'Documents', allowed: (ok) => ok('read', 'printing') },
  { key: 'Internship Requests', path: '/internships', group: 'Documents', allowed: (ok) => ok('read', 'internship') },
  { key: 'Internship Complete', path: '/internship-complete', group: 'Documents', allowed: (ok) => ok('read', 'internship') },
  { key: 'Letter Templates', path: '/letter-templates', group: 'Documents', allowed: (ok) => ok('read', 'lettertemplate') },
  // Events: seminars, workshops and webinars with a sign-up link / QR code, an optional quiz and e-mailed certificates
  { key: 'Seminars & Workshops', path: '/events', group: 'Events', allowed: (ok) => ok('read', 'event') },
  // the colleges' portal (accounts, bookings, calendar, placement, catalogue, reports) and the leads that come from colleges
  { key: 'Campus Connect', path: '/campus-connect', group: 'Events', allowed: (ok) => ok('read', 'campus') },
  { key: 'College Leads', path: '/college-leads', group: 'Events', allowed: (ok) => ok('read', 'collegelead') },
  { key: 'Certificate Designs', path: '/certificate-designs', group: 'Events', allowed: (ok) => ok('read', 'certdesign') },
  // HR & team: everyone's own attendance, leaves and weekly report (My HR) and tasks; HR's employees, attendance and leaves
  { key: 'My HR', path: '/my-hr', group: 'HR', allowed: () => true },
  { key: 'My Weekly Report', path: '/my-weekly-report', group: 'HR', allowed: () => true },
  { key: 'Tasks', path: '/tasks', group: 'HR', allowed: () => true },
  { key: 'Weekly Reports', path: '/weekly-reports', group: 'HR', allowed: (ok) => ok('read', 'weeklyreport') || ok('approve', 'weeklyreport') },
  { key: 'Employees', path: '/hr/employees', group: 'HR', allowed: (ok) => ok('read', 'staff') },
  { key: 'Staff Attendance', path: '/hr/attendance', group: 'HR', allowed: (ok) => ok('read', 'staff') || ok('attendance', 'staff') },
  { key: 'Leaves', path: '/hr/leaves', group: 'HR', allowed: (ok) => ok('read', 'staff') || ok('approve', 'staff') },
  { key: 'Payroll', path: '/hr/payroll', group: 'HR', allowed: (ok) => ok('read', 'payroll') },
  // what being late costs (the same rules as Payroll → Late rules), on a page of its own
  { key: 'Late Rules', path: '/hr/late-rules', group: 'Administration', allowed: (ok) => ok('update', 'payroll') },
  { key: 'Face Enrolment', path: '/hr/faces', group: 'HR', allowed: (ok) => ok('update', 'staff') },
  // head office only: branch tablets asking from the /tablet link, to accept (which makes the tablet's own login) or switch off
  { key: 'Tablet Requests', path: '/hr/tablets', group: 'HR', allowed: (ok) => ok('create', 'branch') && ok('read', 'staff') },
  { key: 'Teams', path: '/hr/teams', group: 'HR', allowed: (ok) => ok('read', 'staff') || ok('members', 'staff') },
  // Reports: the numbers, charts and the day-by-day calendar of the admissions work.
  { key: 'Collection', path: '/collection', group: 'Reports', allowed: (ok) => ok('read', 'fee') },
  // money going out (by branch and category, with proof); collections minus expenses = net profit
  { key: 'Expenses', path: '/expenses', group: 'Reports', allowed: (ok) => ok('read', 'expense') },
  { key: 'Reports', path: '/reports', group: 'Reports', allowed: (ok) => ok('read', 'report') },
  { key: 'Graphs', path: '/graphs', group: 'Reports', allowed: (ok) => ok('read', 'report') },
  // the comparison charts each person builds: months against each other, branches side by side, expense categories
  { key: 'Compare', path: '/compare', group: 'Reports', allowed: (ok) => ok('read', 'report') || ok('read', 'expense') },
  // who leads the board: telecallers / counselors (conversion), trainers (index) and students (ranking)
  { key: 'Leaderboards', path: '/leaderboards', group: 'Reports', allowed: (ok) => ok('read', 'report') || ok('read', 'enquiry') || ok('read', 'lead') || ok('read', 'teaching') },
  { key: 'Calendar', path: '/calendar', group: 'Reports', allowed: (ok) => ok('read', 'call') || ok('read', 'enquiry') || ok('read', 'registration') || ok('read', 'fee') },
  { key: 'Fees', path: '/fees', group: 'Management', allowed: (ok) => ok('read', 'fee') },
  { key: 'Students', path: '/students', group: 'Management', allowed: (ok) => ok('read', 'certificate') },
  // batches: make them, set the trainer and timetable, put students in (with the day they join the batch)
  { key: 'Batches', path: '/batches', group: 'Teaching', allowed: (ok) => ok('read', 'batch') },
  { key: 'Courses', path: '/courses', group: 'Management', allowed: (ok) => ok('read', 'catalog') },
  { key: 'Course Categories', path: '/course-categories', group: 'Management', allowed: (ok) => ok('read', 'catalog') },
  // the student portal's help tickets, answered by the branch; and the notice board students see
  { key: 'Announcements', path: '/announcements', group: 'Management', allowed: (ok) => ok('read', 'announcement') },
  // the words of the birthday e-mail and card, help desk and trainer e-mails, ready-made announcements
  { key: 'Message Templates', path: '/message-templates', group: 'Management', allowed: (ok) => ok('read', 'template') },
  // a WhatsApp campaign (made in AiSensy, listed in Settings) sent to students or leads picked by a filter
  { key: 'Bulk WhatsApp', path: '/whatsapp', group: 'Management', allowed: (ok) => ok('read', 'broadcast') },
  { key: 'Users & Staff', path: '/users', group: 'Administration', allowed: (ok) => ok('read', 'user') },
  { key: 'Roles & Permissions', path: '/roles', group: 'Administration', allowed: (ok) => ok('read', 'role') },
  { key: 'Branches', path: '/branches', group: 'Administration', allowed: (ok) => ok('read', 'branch') },
  { key: 'Logs', path: '/logs', group: 'Administration', allowed: (ok) => ok('read', 'audit') },
  { key: 'Sign-in Security', path: '/login-logs', group: 'Administration', allowed: (ok) => ok('security', 'setting'), headOffice: true },
  // everyone: what they deleted, for 30 days (head office: everything; deleting for good is head office's alone)
  { key: 'Recycle Bin', path: '/recycle-bin', group: 'Administration', allowed: () => true },
  // head office: a branch's students and payments from the old techcadd system (phpMyAdmin CSV), re-runnable to sync
  // many calls, leads, admissions, payments or expenses at once from a sample sheet (each kind its own "Bulk upload" tick)
  { key: 'Bulk Upload', path: '/bulk-upload', group: 'Administration', allowed: (ok) => (['call', 'enquiry', 'weblead', 'collegelead', 'b2b', 'registration', 'transfer', 'fee', 'expense', 'catalog', 'user', 'batch', 'attendance'] as const).some((r) => ok('import', r)) },
  // head office: the nightly money check's mismatches, where each one is (branch, student, receipt, amount)
  { key: 'Money Check', path: '/money-check', group: 'Administration', allowed: (ok) => ok('create', 'branch') && ok('update', 'setting'), headOffice: true },
  { key: 'Old System Import', path: '/import-old', group: 'Administration', allowed: (ok) => ok('create', 'branch'), headOffice: true },
  { key: 'Settings', path: '/settings', group: 'Administration', allowed: () => true },
]
/** What the menu and the breadcrumb show, where it differs from the key. */
export const LABEL: Partial<Record<ModuleKey, string>> = { Employees: 'Cards & Readers', Enquiry: 'Visited Enquiry', Collection: 'Collections', 'Trainer Requests': 'Requests from Trainers', Transfers: 'Transfer Requests', 'Shared Students': 'Class Requests' }
export const labelOf = (k: ModuleKey) => LABEL[k] ?? k
/** What each page is for, shown as a tooltip on the menu. */
export const ABOUT: Record<ModuleKey, string> = {
  Dashboard: 'Your day at a glance: today’s numbers, tasks and alerts.',
  Overdues: 'Leads past their follow-up date and fees past their installment date.',
  'Help Desk': 'Students’ questions from the portal: answer, assign and close tickets.',
  'My Tickets': 'Tickets you raised to your branch manager or head office, and tickets given to you.',
  'My Classes': 'The batches you teach: mark today’s class, tick the syllabus, give marks and share notes.',
  'Class Ratings': 'The stars and remarks students give each day’s class (under 4 stars always with a remark).',
  'Master Classes': 'Special classes with a title, instructor, date and link, for the students you pick by branch, course and trainer. Students press “I’m interested” in their portal; send the invitation on WhatsApp.',
  Batches: 'Make batches, set their trainer, days and time, and put students in them with the day they join.',
  Trainers: 'Students (total, active, online, on hold, taking classes) and each trainer’s students: syllabus %, attendance %, ratings and flags.',
  'Class Management': 'The batches other trainers teach: attendance, syllabus, tests and marks, notes and capstone approval.',
  'Trainer Requests': 'Trainers asking for a student’s new class time (the counselor approves it), for a student to go to another trainer (the academic manager moves them), and saying a course is complete (attendance, syllabus and project checked).',
  'Project Help': 'Students asking for project or study help: offer to help and follow up.',
  'Random Call': 'Log walk-in and phone calls, and follow them up.',
  Leads: 'People who contacted you (website, e-mail, other) but have not visited yet.',
  'Web Leads': 'Leads that came from the website and online forms.',
  'B2B Partners': 'Business partners who send leads for a commission: their logins, the B2B inbox, their students, earnings and payouts.',
  'Lead Categories': 'The categories calls, leads and enquiries sit in, and who is in each.',
  'Transferred Leads': 'Calls and leads that went to the RM team: who has them now, their follow-ups and history, and requests to get one back.',
  'Team Progress': 'Counselors and telecallers ranked on their leads: registered, within 3 days, sent to the RM team.',
  'My Leads': 'The leads given to you to call and follow up.',
  'Lead Distribution': 'Share out new leads among the counselors and telecallers.',
  Enquiry: 'People who visited the branch: record and follow up their enquiry.',
  Registration: 'Enrol students from enquiries or directly, and set them active, on hold or discontinued.',
  'Enquiry Update': 'Find an enquiry by phone number and update its status.',
  Transfers: 'Request Transfer: move a student to another branch for good (registration, fees and login move once accepted).',
  'Shared Students': 'Request Class: a student takes some classes in another branch; registration and fees stay at home.',
  'Student Requests': 'Class and transfer requests from other branches: the counselor accepts, the academic manager assigns a trainer.',
  'Certificate Requests': 'Certificate requests and what still blocks them (fees, attendance, capstone).',
  'Issue Certificate': 'Issue approved certificates and e-mail them to the students.',
  'Print Certificates': 'Certificates issued and waiting to be printed. Downloading one marks it printed.',
  'Internship Requests': 'Students’ internship requests.',
  'Internship Complete': 'Internship letters for students who finished their internship.',
  'Letter Templates': 'The wording of certificates and letters that get printed.',
  'Seminars & Workshops': 'Seminars, workshops and webinars: a sign-up link and QR code, an optional quiz, and certificates by e-mail.',
  'Campus Connect': 'The colleges’ portal: TPO and staff accounts, activity bookings to approve, the calendar, placement drives, the catalogue, feedback and reports.',
  'College Leads': 'People from colleges: quiz and seminar sign-ups, open-link sign-ups and leads added by hand, by college and site. Each also becomes a Lead.',
  'Certificate Designs': 'Design certificates on a canvas: start from a template, a blank page or a picture.',
  Collection: 'Fee money collected: by day, mode and counselor.',
  Expenses: 'Money going out (rent, salaries, bills…) by branch and category, with the proof; and the net profit.',
  Reports: 'Reports on admissions and fees, worked out live from the records.',
  Graphs: 'Charts of leads, admissions and fees over time.',
  Compare: 'Build your own comparison charts: this month against last month, branch against branch, category against category.',
  Leaderboards: 'Who leads: counselors by conversion, trainers and students by score.',
  Calendar: 'Calls, follow-ups, visits and admissions day by day.',
  Fees: 'Each student’s fee plan, payments, receipts and discounts.',
  Students: 'Every student: details, fees, certificates and documents, portal login and attendance calendar.',
  Courses: 'The course list every enquiry, registration and batch picks from.',
  'Course Categories': 'Course categories and the head whose signature goes on their certificates.',
  Announcements: 'Notices shown on the students’ notice board.',
  'Message Templates': 'The words of the e-mails the panel sends (birthday, certificate, help…).',
  'Bulk WhatsApp': 'Send a WhatsApp campaign to students or leads: by branch, course, status or lead category.',
  'Users & Staff': 'Everyone in one list: their login and roles, and (HR) their code, card, shift and personal file. ' + 'Staff accounts: add people, set their role and branch.',
  'Roles & Permissions': 'What each role is allowed to see and do.',
  Branches: 'Create a branch and complete its setup.',
  Logs: 'Who did what and when, across the panel.',
  'Sign-in Security': 'Sign-in history, locked accounts and allowed IP addresses.',
  'My HR': 'Your summary (leaves left and taken, late days and what they cost), attendance, leave applications, tasks, payslips, and the leaderboards of tasks and students.',
  'My Weekly Report': 'Your weekly report: write your week and rate yourself, see your manager’s summary and acknowledge it.',
  Tasks: 'Tasks given to you and by you; give a task to whoever the task chart allows.',
  'Weekly Reports': 'Each person’s week in four steps: their report and self-rating, the week’s attendance and tasks, the manager’s summary (rating, went well, to improve, goals) and their acknowledgement.',
  Employees: 'Cards tapped that belong to nobody yet, and the card readers. People are one list in Users & Staff.',
  'Face Enrolment': 'On an approved branch tablet: enrol employees’ faces (3 looks, with consent) for the face check-in on the kiosk. Only face numbers are kept.',
  'Late Rules': 'What being late costs, branch by branch: minutes late → no cut, some minutes’ pay, half a day or a day; for everyone or the employees picked.',
  'Tablet Requests': 'Head office: branch tablets that asked from the /tablet link. Accept one to make its own login (shown once); switch off, new password or remove.',
  Teams: 'Groups of the branch’s people (a team, a department, a shift) with a lead, and “All members”; used to filter Weekly Reports and Leaves, and shown in everyone’s My HR with who is off.',
  Payroll: 'Salaries, the month’s pay worked out from attendance (absent, unpaid leave, half / short and late days), bonus and deductions, locking and payslips.',
  'Staff Attendance': 'Who came in and when, late and early, time deducted, calendar and sheets; edit times and mark present (with a remark).',
  Leaves: 'Leave applications to approve, and everyone’s paid-leave balance.',
  'Recycle Bin': 'What you deleted, kept 30 days before it is removed for good.',
  'Bulk Upload': 'Upload many calls, leads, students, payments, discounts, expenses, courses, staff, batches or attendance at once: pick the columns, download the sample, fill it, upload.',
  'Money Check': 'Where the payments, receipts and fee ledger do not agree: each mismatch with its branch, student, receipt and amount.',
  'Old System Import': 'Bring a branch’s students and payments over from the old techcadd system; run again to sync.',
  Settings: 'How the panel works for every branch: e-mail, messages, reminders and more.',
}
export const PATH = Object.fromEntries(MODULES.map((m) => [m.key, m.path])) as Record<ModuleKey, string>
export const moduleForPath = (p: string) => [...MODULES].sort((a, b) => b.path.length - a.path.length).find((m) => p === m.path || p.startsWith(m.path + '/'))?.key
