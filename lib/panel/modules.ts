// The panel's pages: one URL each, and who may open them (by permission, so it follows a person's roles).
import type { Action, Resource } from '@/lib/auth/permissions'

type Ok = (a: Action, r: Resource) => boolean
/** The teaching pages belong to those who teach or run the teaching (not head office / branch admin). */
export const TEACHING_ROLES = ['trainer', 'academic_manager']
const teaches = (roles: string[]) => roles.some((r) => TEACHING_ROLES.includes(r))
export type ModuleKey =
  | 'Dashboard' | 'Overdues' | 'My Tickets' | 'My Classes' | 'Project Help' | 'Random Call' | 'Leads' | 'Web Leads' | 'Lead Categories' | 'Enquiry' | 'Registration' | 'Enquiry Update' | 'My Leads' | 'Lead Distribution' | 'Transfers' | 'Shared Students'
  | 'Fees' | 'Collection' | 'Students' | 'Courses' | 'Reports' | 'Graphs' | 'Leaderboards' | 'Calendar' | 'Certificate Requests' | 'Issue Certificate' | 'Internship Requests' | 'Internship Complete' | 'Letter Templates' | 'Course Categories' | 'Help Desk' | 'Announcements' | 'Message Templates' | 'Users & Staff' | 'Roles & Permissions' | 'Branches' | 'Logs' | 'Sign-in Security' | 'Recycle Bin' | 'Settings'

export const MODULES: { key: ModuleKey; path: string; group: string; allowed: (ok: Ok, roles: string[]) => boolean }[] = [
  { key: 'Dashboard', path: '/dashboard', group: 'Overview', allowed: () => true },
  // leads past their follow-up date and fees past their installment date, escalated to the branch manager and head office
  { key: 'Overdues', path: '/overdues', group: 'Overview', allowed: (ok) => ok('read', 'enquiry') || ok('read', 'call') || ok('read', 'fee') },
  // students' questions first, for head office (every branch's tickets) and branch managers only
  { key: 'Help Desk', path: '/help-desk', group: 'Overview', allowed: (_ok, roles) => roles.includes('super_admin') || roles.includes('branch_manager') },
  // every staff member: internal tickets they raised (to the branch manager or head office) and tickets given to them
  { key: 'My Tickets', path: '/my-tickets', group: 'Overview', allowed: () => true },
  // the trainer's own panel, and students' project / study help from every branch
  { key: 'My Classes', path: '/my-classes', group: 'Overview', allowed: (ok, roles) => ok('create', 'attendance') && teaches(roles) },
  { key: 'Project Help', path: '/project-help', group: 'Overview', allowed: (ok, roles) => ok('create', 'attendance') && teaches(roles) },
  { key: 'Random Call', path: '/calls', group: 'Overview', allowed: (ok) => ok('read', 'call') },
  { key: 'Leads', path: '/leads', group: 'Overview', allowed: (ok) => ok('read', 'enquiry') },
  { key: 'Web Leads', path: '/web-leads', group: 'Overview', allowed: (ok) => ok('read', 'weblead') },
  { key: 'Lead Categories', path: '/lead-categories', group: 'Overview', allowed: (ok) => ok('read', 'enquiry') || ok('read', 'call') },
  { key: 'My Leads', path: '/my-leads', group: 'Admissions', allowed: (ok) => ok('read', 'lead') },
  { key: 'Lead Distribution', path: '/lead-distribution', group: 'Admissions', allowed: (ok) => ok('assign', 'lead') },
  { key: 'Enquiry', path: '/enquiries', group: 'Admissions', allowed: (ok) => ok('read', 'enquiry') },
  { key: 'Registration', path: '/registrations', group: 'Admissions', allowed: (ok) => ok('read', 'registration') },
  { key: 'Enquiry Update', path: '/enquiries/update', group: 'Admissions', allowed: (ok) => ok('read', 'enquiry') },
  // students moving between branches: asked by the branch they leave, accepted by the branch they go to
  { key: 'Transfers', path: '/transfers', group: 'Admissions', allowed: (ok) => ok('read', 'registration') },
  // students of one branch taking some classes in another: asked by their branch, accepted into a batch by the other
  { key: 'Shared Students', path: '/shared-students', group: 'Admissions', allowed: (ok) => ok('read', 'registration') || ok('update', 'batch') },
  // Documents: certificates, from the request to the certificate in the student's hand.
  { key: 'Certificate Requests', path: '/certificate-requests', group: 'Documents', allowed: (ok) => ok('read', 'certificate') },
  { key: 'Issue Certificate', path: '/issue-certificate', group: 'Documents', allowed: (ok) => ok('read', 'certificate') },
  { key: 'Internship Requests', path: '/internships', group: 'Documents', allowed: (ok) => ok('read', 'internship') },
  { key: 'Internship Complete', path: '/internship-complete', group: 'Documents', allowed: (ok) => ok('read', 'internship') },
  { key: 'Letter Templates', path: '/letter-templates', group: 'Documents', allowed: (ok) => ok('update', 'setting') },
  // Reports: the numbers, charts and the day-by-day calendar of the admissions work.
  { key: 'Collection', path: '/collection', group: 'Reports', allowed: (ok) => ok('read', 'fee') },
  { key: 'Reports', path: '/reports', group: 'Reports', allowed: (ok) => ok('read', 'report') },
  { key: 'Graphs', path: '/graphs', group: 'Reports', allowed: (ok) => ok('read', 'report') },
  // who leads the board: telecallers / counselors (conversion), trainers (index) and students (ranking)
  { key: 'Leaderboards', path: '/leaderboards', group: 'Reports', allowed: (ok, roles) => ok('read', 'report') || ok('read', 'enquiry') || ok('read', 'lead') || teaches(roles) },
  { key: 'Calendar', path: '/calendar', group: 'Reports', allowed: (ok) => ok('read', 'call') || ok('read', 'enquiry') || ok('read', 'registration') || ok('read', 'fee') },
  { key: 'Fees', path: '/fees', group: 'Management', allowed: (ok) => ok('read', 'fee') },
  { key: 'Students', path: '/students', group: 'Management', allowed: (ok) => ok('read', 'certificate') || ok('read', 'batch') },
  { key: 'Courses', path: '/courses', group: 'Management', allowed: () => true },
  { key: 'Course Categories', path: '/course-categories', group: 'Management', allowed: (ok) => ok('read', 'catalog') },
  // the student portal's help tickets, answered by the branch; and the notice board students see
  { key: 'Announcements', path: '/announcements', group: 'Management', allowed: (ok) => ok('read', 'registration') },
  // the words of the birthday e-mail and card, help desk and trainer e-mails, ready-made announcements
  { key: 'Message Templates', path: '/message-templates', group: 'Management', allowed: (_ok, roles) => roles.includes('super_admin') || roles.includes('branch_manager') },
  { key: 'Users & Staff', path: '/users', group: 'Administration', allowed: (ok) => ok('read', 'user') },
  { key: 'Roles & Permissions', path: '/roles', group: 'Administration', allowed: (ok) => ok('read', 'role') },
  { key: 'Branches', path: '/branches', group: 'Administration', allowed: (ok) => ok('read', 'branch') },
  { key: 'Logs', path: '/logs', group: 'Administration', allowed: (ok) => ok('read', 'audit') },
  { key: 'Sign-in Security', path: '/login-logs', group: 'Administration', allowed: (ok) => ok('update', 'setting') },
  { key: 'Recycle Bin', path: '/recycle-bin', group: 'Administration', allowed: (ok) => ok('update', 'setting') },
  { key: 'Settings', path: '/settings', group: 'Administration', allowed: () => true },
]
/** What the menu and the breadcrumb show, where it differs from the key. */
export const LABEL: Partial<Record<ModuleKey, string>> = { Enquiry: 'Visited Enquiry', Collection: 'Collections' }
export const labelOf = (k: ModuleKey) => LABEL[k] ?? k
export const PATH = Object.fromEntries(MODULES.map((m) => [m.key, m.path])) as Record<ModuleKey, string>
export const moduleForPath = (p: string) => [...MODULES].sort((a, b) => b.path.length - a.path.length).find((m) => p === m.path || p.startsWith(m.path + '/'))?.key
