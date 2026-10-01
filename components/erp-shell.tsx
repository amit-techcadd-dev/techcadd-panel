'use client'

import { useRef, useState } from 'react'
import {
  Activity, Bell, BookOpen, CalendarDays, Check, ChevronDown, Clock3, ClipboardList, FileText, GraduationCap, LayoutDashboard,
  Menu, MoreHorizontal, Phone, Search, Settings, ShieldCheck, SlidersHorizontal, Target, Users, WalletCards, X,
} from 'lucide-react'
import { setActingBranchAction } from '@/app/actions'
import { logoutAction } from '@/app/login/actions'
import { AttendancePanel, type BatchRow, type TrainerOpt } from '@/components/attendance-panel'
import { BranchAdmin, type BranchOpt } from '@/components/branch-admin'
import { CallsPanel, type CallRow } from '@/components/calls-panel'
import { CoursesPanel, type CourseRow } from '@/components/courses-panel'
import { DashboardView } from '@/components/dashboard'
import { TimetablePanel } from '@/components/timetable'
import type { TimetableEntry } from '@/modules/academics/service'
import { EnquiriesPanel, type EnquiryRow } from '@/components/enquiries-panel'
import { FeesPanel } from '@/components/fees-panel'
import { RegistrationsPanel, type RegistrationRow } from '@/components/registrations-panel'
import { ReportsPanel } from '@/components/reports-panel'
import { SettingsPanel } from '@/components/settings-panel'
import { StudentsPanel } from '@/components/students-panel'
import { UsersPanel, type RoleOpt } from '@/components/users-panel'
import { RolesPanel } from '@/components/roles-panel'
import { LeadDistribution } from '@/components/lead-distribution'
import type { Telecaller } from '@/modules/leads/service'
import type { RoleRow } from '@/modules/roles/service'
import type { CertOverviewRow } from '@/modules/certificates/service'
import type { Catalogs } from '@/modules/catalog/service'
import type { FeeRow } from '@/modules/fees/service'
import type { Dashboard, Reports, Summaries } from '@/modules/reports/service'
import type { NotificationLog } from '@/modules/notifications/service'
import type { RuleRow } from '@/modules/settings/service'
import type { StaffRow } from '@/modules/users/service'
import type { SystemAlert } from '@/modules/ops/status'

type Module =
  | 'Dashboard' | 'Random Call' | 'Enquiry' | 'Registration' | 'Enquiry Update' | 'Registration Update' | 'My Leads' | 'Lead Distribution'
  | 'Fees' | 'Students' | 'Attendance' | 'Timetable' | 'Courses' | 'Reports' | 'Users & Staff' | 'Roles & Permissions' | 'Settings'

const NAV: { label: string; items: { label: Module; icon: typeof Phone }[] }[] = [
  { label: 'Overview', items: [{ label: 'Dashboard', icon: LayoutDashboard }, { label: 'Random Call', icon: Phone }] },
  { label: 'Admissions', items: [{ label: 'My Leads', icon: Phone }, { label: 'Lead Distribution', icon: Users }, { label: 'Enquiry', icon: ClipboardList }, { label: 'Registration', icon: FileText }, { label: 'Enquiry Update', icon: Activity }, { label: 'Registration Update', icon: SlidersHorizontal }] },
  { label: 'Management', items: [{ label: 'Fees', icon: WalletCards }, { label: 'Students', icon: GraduationCap }, { label: 'Attendance', icon: CalendarDays }, { label: 'Timetable', icon: Clock3 }, { label: 'Courses', icon: BookOpen }, { label: 'Reports', icon: Target }] },
  { label: 'Administration', items: [{ label: 'Users & Staff', icon: Users }, { label: 'Roles & Permissions', icon: ShieldCheck }, { label: 'Settings', icon: Settings }] },
]

export type ShellUser = {
  id: string; name: string; initials: string; roleLabel: string
  branchName: string; branchInitials: string; branchSub: string; hasBranch: boolean
}

export type ShellData = {
  modules: Module[] // what this role may open
  isSuper: boolean
  actingBranchId: string | null
  branches: BranchOpt[]
  catalogs: Catalogs
  dashboard: Dashboard | null
  reports: Reports | null
  notifications: NotificationLog | null
  systemAlerts: SystemAlert[]
  calls: CallRow[]; callsTotal: number
  summaries: Summaries
  enquiries: EnquiryRow[]; enquiriesTotal: number
  registrations: RegistrationRow[]; registrationsTotal: number
  fees: FeeRow[]; feesTotal: number
  batches: BatchRow[]; trainers: TrainerOpt[]
  timetable: TimetableEntry[]
  certificates: CertOverviewRow[]; certificatesTotal: number
  courses: CourseRow[]
  staff: StaffRow[]
  rules: RuleRow[]
  roles: RoleRow[]
  myLeads: EnquiryRow[]; myLeadsTotal: number
  telecallers: Telecaller[]
  roleOpts: RoleOpt[]
  can: {
    createCall: boolean; promoteCall: boolean
    createEnquiry: boolean; updateEnquiry: boolean
    createRegistration: boolean; updateRegistration: boolean; reactivateRegistration: boolean
    collectFees: boolean; discount: boolean
    createBatch: boolean; markAttendance: boolean; approveCapstone: boolean
    requestCertificate: boolean; approveCertificate: boolean; clearCertificate: boolean
    createCourse: boolean; createUser: boolean; editUser: boolean; editRules: boolean; editRoles: boolean
  }
}

export default function ErpShell({ user, data }: { user: ShellUser; data: ShellData }) {
  const [active, setActive] = useState<Module>('Dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [toast, setToast] = useState('')
  const needsBranch = !user.hasBranch && !data.actingBranchId

  const toastTimer = useRef<number | undefined>(undefined)
  // Each message gets its full 3.2s: a newer message cancels the older one's timer instead of being hidden by it.
  function notify(message: string) {
    window.clearTimeout(toastTimer.current)
    setToast(message)
    toastTimer.current = window.setTimeout(() => setToast(''), 3200)
  }
  function navigate(item: Module) { setActive(item); setSidebarOpen(false) }
  const c = data.can

  function screen() {
    switch (active) {
      case 'Dashboard':
        return <DashboardView data={data.dashboard} firstName={user.name.split(' ')[0]} scopeLabel={data.actingBranchId || !data.isSuper ? user.branchName : 'All branches'} onNavigate={(m) => navigate(m as Module)} canAddEnquiry={c.createEnquiry} alerts={data.systemAlerts} />
      case 'Random Call':
        return <CallsPanel rows={data.calls} total={data.callsTotal} summary={data.summaries.calls} catalogs={data.catalogs} canCreate={c.createCall} canPromote={c.promoteCall} needsBranch={needsBranch} notify={notify} />
      case 'Enquiry':
      case 'Enquiry Update':
        return <EnquiriesPanel mode={active === 'Enquiry' ? 'list' : 'update'} rows={data.enquiries} total={data.enquiriesTotal} summary={data.summaries.enquiries} catalogs={data.catalogs} canCreate={c.createEnquiry} canUpdate={c.updateEnquiry} needsBranch={needsBranch} notify={notify} />
      case 'Registration':
      case 'Registration Update':
        return <RegistrationsPanel mode={active === 'Registration' ? 'list' : 'update'} rows={data.registrations} total={data.registrationsTotal} summary={data.summaries.registrations} catalogs={data.catalogs} canCreate={c.createRegistration} canUpdate={c.updateRegistration} canReactivate={c.reactivateRegistration} needsBranch={needsBranch} notify={notify} />
      case 'Fees':
        return <FeesPanel rows={data.fees} total={data.feesTotal} summary={data.summaries.fees} paymentModes={data.catalogs.paymentModes} canCollect={c.collectFees} canDiscount={c.discount} notify={notify} />
      case 'Students':
        return <StudentsPanel rows={data.certificates} total={data.certificatesTotal} summary={data.summaries.students} canRequest={c.requestCertificate} canApprove={c.approveCertificate} canClear={c.clearCertificate} canCreateLogin={c.createUser} notify={notify} />
      case 'Attendance':
        return <AttendancePanel batches={data.batches} catalogs={data.catalogs} trainers={data.trainers} canCreateBatch={c.createBatch} canMark={c.markAttendance} canApproveCapstone={c.approveCapstone} needsBranch={needsBranch} notify={notify} />
      case 'Timetable':
        return <TimetablePanel entries={data.timetable} isTrainer={!c.createBatch} />
      case 'Courses':
        return <CoursesPanel rows={data.courses} catalogs={data.catalogs} canCreate={c.createCourse} notify={notify} />
      case 'Reports':
        return <ReportsPanel data={data.reports} showBranches={data.isSuper} log={data.notifications} />
      case 'Users & Staff':
        return <UsersPanel rows={data.staff} roles={data.roleOpts} branches={data.branches} isSuper={data.isSuper} canCreate={c.createUser} canEdit={c.editUser} currentUserId={user.id} actingBranchId={data.actingBranchId} notify={notify} />
      case 'My Leads':
        return <EnquiriesPanel mode="mine" rows={data.myLeads} total={data.myLeadsTotal} summary={data.summaries.enquiries} catalogs={data.catalogs} canCreate={false} canUpdate={c.updateEnquiry} needsBranch={false} notify={notify} />
      case 'Lead Distribution':
        return <LeadDistribution telecallers={data.telecallers} branches={data.branches} isSuper={data.isSuper} notify={notify} />
      case 'Roles & Permissions':
        return <RolesPanel roles={data.roles} canEdit={c.editRoles} notify={notify} />
      case 'Settings':
        return (
          <>
            <SettingsPanel rules={data.rules} canEdit={c.editRules} notify={notify} />
            {data.isSuper && <BranchAdmin branches={data.branches} notify={notify} />}
          </>
        )
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><GraduationCap size={20} /></div>
          <div><strong>tech<span>cadd</span></strong><small>Institute ERP</small></div>
          <button className="sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>
        <div className="branch-select">
          <div className="branch-icon">{user.branchInitials}</div>
          {data.isSuper ? (
            <div style={{ flex: 1, minWidth: 0 }}>
              <small>Working in</small>
              <select aria-label="Working branch" value={data.actingBranchId ?? ''} onChange={(e) => { void setActingBranchAction(e.target.value) }} style={{ width: '100%', border: 0, background: 'transparent', fontWeight: 600, fontSize: 12 }}>
                <option value="">All branches (view only)</option>
                {data.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
              </select>
            </div>
          ) : (
            <div><strong>{user.branchName}</strong><small>{user.branchSub}</small></div>
          )}
          {!data.isSuper && <ChevronDown size={15} />}
        </div>
        <nav className="nav-list">
          {NAV.map((group) => {
            const items = group.items.filter((i) => data.modules.includes(i.label))
            if (!items.length) return null
            return (
              <div className="nav-group" key={group.label}>
                <p className="nav-label">{group.label}</p>
                {items.map(({ label, icon: Icon }) => (
                  <button key={label} className={`nav-item ${active === label ? 'active' : ''}`} onClick={() => navigate(label)}>
                    <Icon size={17} /><span>{label}</span>
                    {label === 'Enquiry' && data.summaries.enquiries.new > 0 && <b>{data.summaries.enquiries.new}</b>}
                  </button>
                ))}
              </div>
            )
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-card">
            <div className="avatar">{user.initials}</div>
            <div><strong>{user.name}</strong><span>{user.roleLabel}</span></div>
            <form action={logoutAction}><button type="submit" aria-label="Sign out" title="Sign out"><MoreHorizontal size={17} /></button></form>
          </div>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Open navigation"><Menu size={21} /></button>
          <div className="breadcrumb"><span>Workspace</span><strong>{active}</strong></div>
          <div className="top-actions">
            <div className="global-search"><Search size={16} /><input placeholder="Search anything..." aria-label="Search anything" /></div>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button>
            <div className="top-avatar">{user.initials}</div>
          </div>
        </header>
        {screen()}
      </main>
      {toast && <div className="toast"><div className="toast-check"><Check size={15} /></div>{toast}</div>}
    </div>
  )
}
