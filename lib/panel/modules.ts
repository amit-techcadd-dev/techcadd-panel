// The panel's pages: one URL each, and who may open them (by permission, so it follows a person's roles).
import type { Action, Resource } from '@/lib/auth/permissions'

type Ok = (a: Action, r: Resource) => boolean
export type ModuleKey =
  | 'Dashboard' | 'Random Call' | 'Leads' | 'Web Leads' | 'Lead Categories' | 'Enquiry' | 'Registration' | 'Enquiry Update' | 'My Leads' | 'Lead Distribution'
  | 'Fees' | 'Collection' | 'Students' | 'Attendance' | 'Timetable' | 'Courses' | 'Reports' | 'Graphs' | 'Integrations' | 'Calendar' | 'Certificate Requests' | 'Issue Certificate' | 'Internship Requests' | 'Internship Complete' | 'Letter Templates' | 'Course Categories' | 'Users & Staff' | 'Roles & Permissions' | 'Branches' | 'Logs' | 'Settings'

export const MODULES: { key: ModuleKey; path: string; group: string; allowed: (ok: Ok) => boolean }[] = [
  { key: 'Dashboard', path: '/dashboard', group: 'Overview', allowed: () => true },
  { key: 'Random Call', path: '/calls', group: 'Overview', allowed: (ok) => ok('read', 'call') },
  { key: 'Leads', path: '/leads', group: 'Overview', allowed: (ok) => ok('read', 'enquiry') },
  { key: 'Web Leads', path: '/web-leads', group: 'Overview', allowed: (ok) => ok('read', 'weblead') },
  { key: 'Lead Categories', path: '/lead-categories', group: 'Overview', allowed: (ok) => ok('read', 'enquiry') || ok('read', 'call') },
  { key: 'My Leads', path: '/my-leads', group: 'Admissions', allowed: (ok) => ok('read', 'lead') },
  { key: 'Lead Distribution', path: '/lead-distribution', group: 'Admissions', allowed: (ok) => ok('assign', 'lead') },
  { key: 'Enquiry', path: '/enquiries', group: 'Admissions', allowed: (ok) => ok('read', 'enquiry') },
  { key: 'Registration', path: '/registrations', group: 'Admissions', allowed: (ok) => ok('read', 'registration') },
  { key: 'Enquiry Update', path: '/enquiries/update', group: 'Admissions', allowed: (ok) => ok('read', 'enquiry') },
  // Documents: certificates, from the request to the certificate in the student's hand.
  { key: 'Certificate Requests', path: '/certificate-requests', group: 'Documents', allowed: (ok) => ok('read', 'certificate') },
  { key: 'Issue Certificate', path: '/issue-certificate', group: 'Documents', allowed: (ok) => ok('read', 'certificate') },
  { key: 'Internship Requests', path: '/internships', group: 'Documents', allowed: (ok) => ok('read', 'certificate') },
  { key: 'Internship Complete', path: '/internship-complete', group: 'Documents', allowed: (ok) => ok('read', 'certificate') },
  { key: 'Letter Templates', path: '/letter-templates', group: 'Documents', allowed: (ok) => ok('update', 'setting') },
  // Reports: the numbers, charts and the day-by-day calendar of the admissions work.
  { key: 'Collection', path: '/collection', group: 'Reports', allowed: (ok) => ok('read', 'fee') },
  { key: 'Reports', path: '/reports', group: 'Reports', allowed: (ok) => ok('read', 'report') },
  { key: 'Graphs', path: '/graphs', group: 'Reports', allowed: (ok) => ok('read', 'report') },
  { key: 'Integrations', path: '/integrations', group: 'Reports', allowed: (ok) => ok('read', 'report') },
  { key: 'Calendar', path: '/calendar', group: 'Reports', allowed: (ok) => ok('read', 'call') || ok('read', 'enquiry') || ok('read', 'registration') || ok('read', 'fee') },
  { key: 'Fees', path: '/fees', group: 'Management', allowed: (ok) => ok('read', 'fee') },
  { key: 'Students', path: '/students', group: 'Management', allowed: (ok) => ok('read', 'certificate') },
  { key: 'Attendance', path: '/attendance', group: 'Management', allowed: (ok) => ok('read', 'batch') },
  { key: 'Timetable', path: '/timetable', group: 'Management', allowed: (ok) => ok('read', 'batch') },
  { key: 'Courses', path: '/courses', group: 'Management', allowed: () => true },
  { key: 'Course Categories', path: '/course-categories', group: 'Management', allowed: (ok) => ok('read', 'catalog') },
  { key: 'Users & Staff', path: '/users', group: 'Administration', allowed: (ok) => ok('read', 'user') },
  { key: 'Roles & Permissions', path: '/roles', group: 'Administration', allowed: (ok) => ok('read', 'role') },
  { key: 'Branches', path: '/branches', group: 'Administration', allowed: (ok) => ok('read', 'branch') },
  { key: 'Logs', path: '/logs', group: 'Administration', allowed: (ok) => ok('read', 'audit') },
  { key: 'Settings', path: '/settings', group: 'Administration', allowed: () => true },
]
/** What the menu and the breadcrumb show, where it differs from the key. */
export const LABEL: Partial<Record<ModuleKey, string>> = { Enquiry: 'Visited Enquiry', Collection: 'Collections' }
export const labelOf = (k: ModuleKey) => LABEL[k] ?? k
export const PATH = Object.fromEntries(MODULES.map((m) => [m.key, m.path])) as Record<ModuleKey, string>
export const moduleForPath = (p: string) => [...MODULES].sort((a, b) => b.path.length - a.path.length).find((m) => p === m.path || p.startsWith(m.path + '/'))?.key
