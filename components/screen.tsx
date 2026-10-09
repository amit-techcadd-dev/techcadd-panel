'use client'
// Bridges a server page (which loads only its own data) to its client screen, wiring the shared toast and
// page-to-page navigation. Props are plain data: the server page decides what each screen receives.
import { useRouter } from 'next/navigation'
import { AttendancePanel } from '@/components/attendance-panel'
import { BranchAdmin } from '@/components/branch-admin'
import { CallsPanel } from '@/components/calls-panel'
import { CoursesPanel } from '@/components/courses-panel'
import { DashboardView } from '@/components/dashboard'
import { EnquiriesPanel } from '@/components/enquiries-panel'
import { FeesPanel } from '@/components/fees-panel'
import { LeadCategoriesPanel, LeadCategoryView } from '@/components/lead-categories'
import { LeadDistribution } from '@/components/lead-distribution'
import { useNotify } from '@/components/panel-shell'
import { RegistrationsPanel } from '@/components/registrations-panel'
import { ReportsPanel } from '@/components/reports-panel'
import { RoleHome } from '@/components/role-home'
import { RolesPanel } from '@/components/roles-panel'
import { SettingsPanel } from '@/components/settings-panel'
import { StudentFeesPage } from '@/components/student-fees'
import { StudentsPanel } from '@/components/students-panel'
import { TimetablePanel } from '@/components/timetable'
import { UsersPanel } from '@/components/users-panel'
import { LogsPanel } from '@/components/logs-panel'
import { WebLeadsPanel } from '@/components/web-leads-panel'
import { PATH, type ModuleKey } from '@/lib/panel/modules'

type P<C> = C extends (props: infer X) => unknown ? Omit<X, 'notify' | 'onNavigate'> : never

export type ScreenProps =
  | { name: 'dashboard'; home: P<typeof RoleHome>; dashboard: P<typeof DashboardView> }
  | { name: 'calls'; props: P<typeof CallsPanel> }
  | { name: 'enquiries'; props: P<typeof EnquiriesPanel> }
  | { name: 'registrations'; props: P<typeof RegistrationsPanel> }
  | { name: 'fees'; props: P<typeof FeesPanel> }
  | { name: 'studentFees'; props: P<typeof StudentFeesPage> }
  | { name: 'students'; props: P<typeof StudentsPanel> }
  | { name: 'attendance'; props: P<typeof AttendancePanel> }
  | { name: 'timetable'; props: P<typeof TimetablePanel> }
  | { name: 'courses'; props: P<typeof CoursesPanel> }
  | { name: 'reports'; props: P<typeof ReportsPanel> }
  | { name: 'users'; props: P<typeof UsersPanel> }
  | { name: 'leads'; props: P<typeof LeadDistribution> }
  | { name: 'roles'; props: P<typeof RolesPanel> }
  | { name: 'branches'; props: P<typeof BranchAdmin> }
  | { name: 'settings'; props: P<typeof SettingsPanel> }
  | { name: 'leadCategories'; props: P<typeof LeadCategoriesPanel> }
  | { name: 'leadCategory'; props: P<typeof LeadCategoryView> }
  | { name: 'logs'; props: P<typeof LogsPanel> }
  | { name: 'webLeads'; props: P<typeof WebLeadsPanel> }

export function Screen(s: ScreenProps) {
  const notify = useNotify()
  const router = useRouter()
  const go = (m: string) => { const p = PATH[m as ModuleKey]; if (p) router.push(p) }
  switch (s.name) {
    case 'dashboard': return <><RoleHome {...s.home} onNavigate={go} /><DashboardView {...s.dashboard} onNavigate={go} /></>
    case 'calls': return <CallsPanel {...s.props} notify={notify} />
    case 'enquiries': return <EnquiriesPanel {...s.props} notify={notify} />
    case 'registrations': return <RegistrationsPanel {...s.props} notify={notify} />
    case 'fees': return <FeesPanel {...s.props} notify={notify} />
    case 'studentFees': return <StudentFeesPage {...s.props} notify={notify} />
    case 'students': return <StudentsPanel {...s.props} notify={notify} />
    case 'attendance': return <AttendancePanel {...s.props} notify={notify} />
    case 'timetable': return <TimetablePanel {...s.props} />
    case 'courses': return <CoursesPanel {...s.props} notify={notify} />
    case 'reports': return <ReportsPanel {...s.props} />
    case 'users': return <UsersPanel {...s.props} notify={notify} />
    case 'leads': return <LeadDistribution {...s.props} notify={notify} />
    case 'roles': return <RolesPanel {...s.props} notify={notify} />
    case 'branches': return <BranchAdmin {...s.props} notify={notify} />
    case 'settings': return <SettingsPanel {...s.props} notify={notify} />
    case 'leadCategories': return <LeadCategoriesPanel {...s.props} notify={notify} />
    case 'leadCategory': return <LeadCategoryView {...s.props} />
    case 'logs': return <LogsPanel {...s.props} notify={notify} />
    case 'webLeads': return <WebLeadsPanel {...s.props} notify={notify} />
  }
}
