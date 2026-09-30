'use client'

import { useMemo, useState } from 'react'
import { logoutAction } from '@/app/login/actions'
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Clock3,
  Download,
  Edit3,
  Eye,
  FileText,
  Filter,
  GraduationCap,
  LayoutDashboard,
  Menu,
  MoreHorizontal,
  Phone,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Target,
  Users,
  WalletCards,
  X,
} from 'lucide-react'

type Module = 'Dashboard' | 'Enquiry' | 'Registration' | 'Fees' | 'Students' | 'Courses' | 'Reports' | 'Users & Staff' | 'Settings' | 'Random Call' | 'Enquiry Update' | 'Registration Update'

type Enquiry = { id: string; name: string; phone: string; course: string; branch: string; source: string; date: string; staff: string; status: string; follow: string }

const navGroups = [
  { label: 'Overview', items: [{ label: 'Dashboard', icon: LayoutDashboard }, { label: 'Random Call', icon: Phone }] },
  { label: 'Admissions', items: [{ label: 'Enquiry', icon: ClipboardList }, { label: 'Registration', icon: FileText }, { label: 'Enquiry Update', icon: Activity }, { label: 'Registration Update', icon: SlidersHorizontal }] },
  { label: 'Management', items: [{ label: 'Fees', icon: WalletCards }, { label: 'Students', icon: GraduationCap }, { label: 'Courses', icon: BookOpen }, { label: 'Reports', icon: Target }] },
  { label: 'Administration', items: [{ label: 'Users & Staff', icon: Users }, { label: 'Settings', icon: Settings }] },
]

const enquiries: Enquiry[] = [
  { id: 'ENQ-24091', name: 'Aarav Mehta', phone: '+91 98765 43210', course: 'Full Stack Development', branch: 'Bandra West', source: 'Website', date: '24 Sep 2024', staff: 'Priya S.', status: 'Follow-up', follow: 'Today, 4:30 PM' },
  { id: 'ENQ-24090', name: 'Ananya Iyer', phone: '+91 99887 11223', course: 'Data Science', branch: 'Andheri', source: 'Instagram', date: '24 Sep 2024', staff: 'Rahul K.', status: 'Interested', follow: '25 Sep 2024' },
  { id: 'ENQ-24089', name: 'Kabir Shah', phone: '+91 98700 55121', course: 'UI/UX Design', branch: 'Powai', source: 'Referral', date: '23 Sep 2024', staff: 'Priya S.', status: 'New', follow: '—' },
  { id: 'ENQ-24088', name: 'Ishita Rao', phone: '+91 97654 83012', course: 'Digital Marketing', branch: 'Bandra West', source: 'Google Ads', date: '23 Sep 2024', staff: 'Amit R.', status: 'Contacted', follow: '27 Sep 2024' },
  { id: 'ENQ-24087', name: 'Vihaan Kapoor', phone: '+91 98200 78122', course: 'Cyber Security', branch: 'Andheri', source: 'Walk-in', date: '22 Sep 2024', staff: 'Rahul K.', status: 'Converted', follow: '—' },
]

const statCards = [
  { label: 'Total enquiries', value: '1,284', change: '+12.5%', trend: 'up', icon: ClipboardList, tone: 'blue' },
  { label: 'New enquiries', value: '86', change: '+8.2%', trend: 'up', icon: Sparkles, tone: 'violet' },
  { label: 'Follow-ups due', value: '24', change: '-4.6%', trend: 'down', icon: Clock3, tone: 'amber' },
  { label: 'Total registrations', value: '642', change: '+18.4%', trend: 'up', icon: FileText, tone: 'green' },
  { label: 'Total students', value: '2,846', change: '+9.1%', trend: 'up', icon: GraduationCap, tone: 'navy' },
  { label: 'Fees collected', value: '₹48.6L', change: '+14.8%', trend: 'up', icon: CircleDollarSign, tone: 'teal' },
]

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = { New: 'status-blue', Contacted: 'status-slate', 'Follow-up': 'status-amber', Interested: 'status-violet', Converted: 'status-green', 'Not Interested': 'status-red', Closed: 'status-slate' }
  return <span className={`status-badge ${styles[status] || 'status-slate'}`}><span className="status-dot" />{status}</span>
}

function MiniBars() {
  const values = [42, 58, 49, 71, 65, 82, 77, 92, 75, 84, 96, 88]
  return <div className="bars-chart">{values.map((value, index) => <div className="bar-group" key={index}><div className="bar-value" style={{ height: `${value}%` }} /><span>{['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][index]}</span></div>)}</div>
}

function TrendLine() {
  return <div className="trend-wrap"><svg viewBox="0 0 640 190" preserveAspectRatio="none" role="img" aria-label="Enquiries and registrations trend chart"><defs><linearGradient id="blueFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#3b82f6" stopOpacity=".18" /><stop offset="100%" stopColor="#3b82f6" stopOpacity="0" /></linearGradient></defs><path d="M0 139 C45 128 58 143 98 116 S160 100 191 111 S239 73 276 91 S326 62 360 78 S406 49 446 64 S492 27 520 53 S580 34 640 18 L640 190 L0 190Z" fill="url(#blueFill)" /><path d="M0 139 C45 128 58 143 98 116 S160 100 191 111 S239 73 276 91 S326 62 360 78 S406 49 446 64 S492 27 520 53 S580 34 640 18" fill="none" stroke="#3b82f6" strokeWidth="3" strokeLinecap="round" /><path d="M0 157 C45 148 61 164 98 139 S159 127 191 145 S239 107 276 125 S326 105 360 121 S406 91 446 108 S492 72 520 101 S580 85 640 63" fill="none" stroke="#a5b4fc" strokeWidth="2.5" strokeDasharray="5 5" strokeLinecap="round" /></svg><div className="chart-x"><span>Jan</span><span>Mar</span><span>May</span><span>Jul</span><span>Sep</span><span>Nov</span></div></div>
}

export type ShellUser = { name: string; initials: string; roleLabel: string; branchName: string; branchInitials: string; branchSub: string }

export default function ErpShell({ user }: { user: ShellUser }) {
  const [active, setActive] = useState<Module>('Dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [toast, setToast] = useState('')
  const [page, setPage] = useState(1)
  const [enquiriesData, setEnquiriesData] = useState(enquiries)
  const filtered = useMemo(() => enquiriesData.filter((item) => `${item.name} ${item.id} ${item.course} ${item.phone}`.toLowerCase().includes(search.toLowerCase())), [enquiriesData, search])

  function notify(message: string) { setToast(message); window.setTimeout(() => setToast(''), 2600) }
  function navigate(item: Module) { setActive(item); setSidebarOpen(false); setPage(1) }
  function addEnquiry(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); setShowForm(false); notify('Enquiry added successfully'); }
  function convert(id: string) { setEnquiriesData((rows) => rows.map((row) => row.id === id ? { ...row, status: 'Converted' } : row)); notify('Enquiry marked as converted') }

  return <div className="app-shell">
    <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark"><GraduationCap size={20} /></div><div><strong>tech<span>cadd</span></strong><small>Institute ERP</small></div><button className="sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={18} /></button></div>
      <div className="branch-select"><div className="branch-icon">{user.branchInitials}</div><div><strong>{user.branchName}</strong><small>{user.branchSub}</small></div><ChevronDown size={15} /></div>
      <nav className="nav-list">{navGroups.map((group) => <div className="nav-group" key={group.label}><p className="nav-label">{group.label}</p>{group.items.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${active === label ? 'active' : ''}`} onClick={() => navigate(label as Module)}><Icon size={17} /><span>{label}</span>{label === 'Enquiry' && <b>12</b>}</button>)}</div>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><AlertCircle size={16} /></div><div><strong>Need help?</strong><span>Visit our help center</span></div><ChevronRight size={15} /></div><div className="user-card"><div className="avatar">{user.initials}</div><div><strong>{user.name}</strong><span>{user.roleLabel}</span></div><form action={logoutAction}><button type="submit" aria-label="Sign out" title="Sign out"><MoreHorizontal size={17} /></button></form></div></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><button className="mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Open navigation"><Menu size={21} /></button><div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{active}</strong></div><div className="top-actions"><div className="global-search"><Search size={16} /><input placeholder="Search anything..." aria-label="Search anything" /><kbd>⌘ K</kbd></div><button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button><div className="top-avatar">{user.initials}</div></div></header>
      {active === 'Dashboard' ? <Dashboard onNavigate={navigate} notify={notify} firstName={user.name.split(' ')[0]} /> : active === 'Enquiry' ? <EnquiryPage search={search} setSearch={setSearch} data={filtered} page={page} setPage={setPage} onAdd={() => setShowForm(true)} onConvert={convert} /> : <ModulePlaceholder title={active} onAdd={() => setShowForm(true)} notify={notify} />}
    </main>
    {showForm && <FormModal active={active} onClose={() => setShowForm(false)} onSave={addEnquiry} />} 
    {toast && <div className="toast"><div className="toast-check"><Check size={15} /></div>{toast}</div>}
  </div>
}

function Dashboard({ onNavigate, notify, firstName }: { onNavigate: (m: Module) => void; notify: (m: string) => void; firstName: string }) {
  return <section className="page-container"><div className="page-heading"><div><p className="eyebrow">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p><h1>Good morning, {firstName} <span>✦</span></h1><p className="subheading">Here&apos;s what&apos;s happening across your institute today.</p></div><div className="heading-actions"><button className="button secondary"><CalendarDays size={16} /> This month <ChevronDown size={14} /></button><button className="button primary" onClick={() => onNavigate('Enquiry')}><Plus size={17} /> Add enquiry</button></div></div><div className="stats-grid">{statCards.map(({ label, value, change, trend, icon: Icon, tone }) => <div className="stat-card" key={label}><div className={`stat-icon ${tone}`}><Icon size={18} /></div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className={`stat-change ${trend}`}><span>{trend === 'up' ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />} {change}</span><em>vs last month</em></div></div>)}</div><div className="dashboard-grid"><div className="panel trend-panel"><PanelHeader title="Enquiries vs registrations" meta="Last 12 months" tabs /><div className="chart-legend"><span><i className="legend-blue" /> Enquiries <strong>1,284</strong></span><span><i className="legend-light" /> Registrations <strong>642</strong></span></div><TrendLine /></div><div className="panel follow-panel"><PanelHeader title="Today&apos;s follow-ups" action="View all" onAction={() => onNavigate('Enquiry')} /><div className="follow-list">{[['AM', 'Aarav Mehta', 'Full Stack Development', '4:30 PM', 'blue'], ['AR', 'Ananya Iyer', 'Data Science', '5:15 PM', 'violet'], ['KS', 'Kabir Shah', 'UI/UX Design', '6:00 PM', 'amber']].map(([initials, name, course, time, tone]) => <div className="follow-item" key={name}><div className={`small-avatar ${tone}`}>{initials}</div><div className="follow-info"><strong>{name}</strong><span>{course}</span></div><div className="follow-time"><Clock3 size={13} />{time}</div></div>)}</div><button className="panel-link" onClick={() => onNavigate('Enquiry')}>View all follow-ups <ChevronRight size={14} /></button></div><div className="panel admissions-panel"><PanelHeader title="Monthly admissions" meta="2024" /><MiniBars /></div><div className="panel activity-panel"><PanelHeader title="Recent activity" action="View all" onAction={() => notify('Activity history opened')} /><div className="activity-list">{[['RS', 'Rohan Shah registered for', 'Digital Marketing', '10 min ago'], ['✓', 'Payment received from', 'Ishita Rao · ₹18,000', '42 min ago'], ['AM', 'Aarav Mehta enquiry was', 'updated by Priya Sharma', '1 hr ago']].map(([avatar, title, detail, time]) => <div className="activity-item" key={title}><div className="activity-avatar">{avatar}</div><div><strong>{title}</strong><span>{detail}</span></div><time>{time}</time></div>)}</div></div></div><div className="bottom-grid"><div className="panel course-panel"><PanelHeader title="Students by course" meta="2,846 total students" /><div className="course-content"><div className="donut"><div><strong>2,846</strong><span>Students</span></div></div><div className="course-legend">{[['Full Stack Development', '32%', '#3b82f6'], ['Data Science', '24%', '#8b5cf6'], ['UI/UX Design', '18%', '#f59e0b'], ['Other courses', '26%', '#cbd5e1']].map(([course, percent, color]) => <div key={course}><i style={{ background: color }} /><span>{course}</span><strong>{percent}</strong></div>)}</div></div></div><div className="panel quick-panel"><PanelHeader title="Quick actions" meta="Shortcuts" /><div className="quick-grid">{[['Add enquiry', ClipboardList, 'blue', 'Enquiry'], ['Record payment', CircleDollarSign, 'green', 'Fees'], ['Add student', GraduationCap, 'violet', 'Students'], ['Export report', Download, 'amber', 'Reports']].map(([label, Icon, tone, route]) => <button key={label as string} onClick={() => route === 'Enquiry' ? onNavigate('Enquiry') : notify(`${label} opened`)}><span className={`quick-icon ${tone}`}><Icon size={17} /></span>{label as string}<ChevronRight size={14} /></button>)}</div></div></div></section>
}

function PanelHeader({ title, meta, action, onAction, tabs }: { title: string; meta?: string; action?: string; onAction?: () => void; tabs?: boolean }) { return <div className="panel-header"><div><h2>{title}</h2>{meta && <span>{meta}</span>}</div>{tabs ? <div className="chart-tabs"><button className="selected">Overview</button><button>Comparison</button></div> : action ? <button className="text-button" onClick={onAction}>{action} <ChevronRight size={14} /></button> : null}</div> }

function EnquiryPage({ search, setSearch, data, page, setPage, onAdd, onConvert }: { search: string; setSearch: (s: string) => void; data: Enquiry[]; page: number; setPage: (n: number) => void; onAdd: () => void; onConvert: (id: string) => void }) {
  return <section className="page-container table-page"><div className="page-heading"><div><p className="eyebrow">Admissions / Lead management</p><h1>Enquiries</h1><p className="subheading">Track, manage and convert your student enquiries.</p></div><div className="heading-actions"><button className="button secondary"><Download size={16} /> Export</button><button className="button primary" onClick={onAdd}><Plus size={17} /> Add enquiry</button></div></div><div className="table-summary"><div><strong>1,284</strong><span>Total enquiries</span></div><div><strong className="text-blue">86</strong><span>New this month</span></div><div><strong className="text-amber">24</strong><span>Follow-ups due</span></div><div><strong className="text-green">642</strong><span>Converted</span></div></div><div className="panel table-panel"><div className="table-toolbar"><div className="table-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search enquiries..." /></div><div className="filter-actions"><button className="filter-button"><Filter size={15} /> Filters <span>2</span></button><button className="filter-button">All statuses <ChevronDown size={14} /></button><button className="filter-button">All courses <ChevronDown size={14} /></button></div></div><div className="table-scroll"><table><thead><tr><th><input type="checkbox" aria-label="Select all" /></th><th>Enquiry ID</th><th>Student</th><th>Course interested</th><th>Branch</th><th>Source</th><th>Assigned staff</th><th>Status</th><th>Next follow-up</th><th /></tr></thead><tbody>{data.map((item) => <tr key={item.id}><td><input type="checkbox" aria-label={`Select ${item.name}`} /></td><td><strong className="id-text">{item.id}</strong><small>{item.date}</small></td><td><div className="student-cell"><div className="small-avatar blue">{item.name.split(' ').map((n) => n[0]).join('')}</div><div><strong>{item.name}</strong><span>{item.phone}</span></div></div></td><td>{item.course}</td><td>{item.branch}</td><td>{item.source}</td><td><div className="staff-cell"><div className="tiny-avatar">{item.staff.split(' ').map((n) => n[0]).join('')}</div>{item.staff}</div></td><td><button onClick={() => item.status !== 'Converted' && onConvert(item.id)}><StatusBadge status={item.status} /></button></td><td><span className={item.follow.includes('Today') ? 'due-text' : ''}>{item.follow}</span></td><td><button className="row-menu" aria-label={`More actions for ${item.name}`}><MoreHorizontal size={17} /></button></td></tr>)}</tbody></table></div><div className="pagination"><span>Showing <strong>1–{data.length}</strong> of <strong>1,284</strong> enquiries</span><div><button disabled={page === 1} onClick={() => setPage(Math.max(1, page - 1))}><ChevronLeft size={15} /></button><button className="current">1</button><button onClick={() => setPage(2)}>2</button><button onClick={() => setPage(3)}>3</button><span>...</span><button onClick={() => setPage(2)}><ChevronRight size={15} /></button></div></div></div></section>
}


function FormModal({ active, onClose, onSave }: { active: Module; onClose: () => void; onSave: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const [step, setStep] = useState(0)
  const title = active === 'Random Call' ? 'Log random call' : active === 'Registration' ? 'New registration' : active === 'Fees' ? 'Record fee payment' : active === 'Enquiry Update' ? 'Update enquiry' : active === 'Registration Update' ? 'Update registration' : `Add ${active.toLowerCase()}`
  const field = (label: string, type = 'text', required = false, placeholder = '') => <label key={label}>{label}{required && <span className="required-mark">*</span>}<input type={type} required={required} placeholder={placeholder} /></label>
  const select = (label: string, options: string[], required = false) => <label key={label}>{label}{required && <span className="required-mark">*</span>}<select required={required} defaultValue=""><option value="" disabled>Select {label.toLowerCase()}</option>{options.map((option) => <option key={option}>{option}</option>)}</select></label>
  const isEnquiry = active === 'Enquiry' || active === 'Random Call'
  const isRegistration = active === 'Registration'
  const isFees = active === 'Fees'
  const steps = isFees ? ['Payment', 'Confirmation'] : ['Personal', isEnquiry || isRegistration ? 'Academic' : 'Details', 'Review']
  const isLast = step === steps.length - 1
  const next = () => setStep((current) => Math.min(current + 1, steps.length - 1))
  return <div className="modal-backdrop" onMouseDown={(event) => event.currentTarget === event.target && onClose()}><form className="modal-card step-modal" onSubmit={(event) => { if (!isLast) { event.preventDefault(); next() } else onSave(event) }}>
    <div className="modal-head"><div><p className="eyebrow">{isFees ? 'Payments' : 'Admissions'} <span className="step-count">Step {step + 1} of {steps.length}</span></p><h2>{title}</h2><p className="modal-description">Add the essentials first, then finish with a quick review.</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close form"><X size={18} /></button></div>
    <div className="stepper" aria-label="Form progress">{steps.map((label, index) => <div className={`step-item ${index === step ? 'current' : ''} ${index < step ? 'complete' : ''}`} key={label}><span>{index < step ? <Check size={13} /> : index + 1}</span><strong>{label}</strong></div>)}</div>
    {step === 0 && <div className="form-section step-content"><h3>{isFees ? 'Payment details' : 'Personal details'}</h3><p className="section-hint">{isFees ? 'Record the payment against an existing student registration.' : 'Start with the student&apos;s basic contact information.'}</p><div className="form-grid">{isFees ? <>{field('Registration ID', 'text', true, 'REG-24001')}{field('Amount received', 'number', true, '₹ Amount')}{select('Mode of payment', ['Cash', 'Online', 'Card Payment', 'Cheque'], true)}{field('Next installment date', 'date', true)}</> : <>{field('First name', 'text', true, 'e.g. Riya')}{field('Last name', 'text', false, 'Optional')}{field('Contact no.', 'tel', true, '+91 98765 43210')}{field('Alternate no.', 'tel', false, 'Optional')}{field('Email ID', 'email', false, 'student@email.com')}{field('Date of birth', 'date')}{field('Father name', 'text', isRegistration)}{field('Parents/Guardian contact no.', 'tel', false)}</>}</div></div>}
    {step === 1 && <div className="form-section step-content"><h3>{isFees ? 'Confirmation' : isEnquiry || isRegistration ? 'Academic and lead details' : 'Update details'}</h3><p className="section-hint">Choose the relevant information for this record.</p><div className="form-grid">{isFees ? <>{field('Next installment amount', 'number', true, '₹ Amount')}{field('Receipt note', 'text', false, 'Optional')}</> : isEnquiry || isRegistration ? <>{select('Current status', ['Student', 'Working', 'Unemployed', 'Abroad'], true)}{select('Mode of classes', ['Online', 'Offline'], true)}{select('Department', ['Basic & Accounting', 'CSE-IT', 'Graphic Designing', 'Digital Marketing', 'CAD/CAM', 'Video Editing', 'Robotics'], true)}{select('Course', ['Full Stack Development', 'Data Science', 'UI/UX Design', 'Digital Marketing', 'CAD/CAM', 'Video Editing'], true)}{select('Source of enquiry', ['Random call', 'Direct visit', 'Banners/Posters', 'Reference', 'Social Media', 'Just Dial', 'Seminar', 'Paid Lead', 'Other'], isEnquiry)}{field('Expected to join', 'date')}{select('Lead assign', ['Priya Sharma', 'Rahul Kumar', 'Amit Rao'])}</> : <>{field(active === 'Enquiry Update' ? 'Phone no.' : 'Registration ID', 'text', true)}{field('Date', 'date', true)}{select('Status update', active === 'Enquiry Update' ? ['Dead enquiry', 'Will take to register'] : ['Active', 'Discontinue', 'On Hold'], true)}</>}</div></div>}
    {step === 2 && <div className="form-section step-content"><h3>Review and notes</h3><p className="section-hint">Everything looks good? Add an optional note before saving.</p><div className="review-card"><Check size={16} /><div><strong>Ready to save</strong><span>Required details are collected across the previous steps.</span></div></div><label className="full-label">Remarks<textarea placeholder="Add notes, follow-up details or final remarks..." /></label></div>}
    <div className="modal-actions"><button type="button" className="button secondary" onClick={step === 0 ? onClose : () => setStep(step - 1)}>{step === 0 ? 'Cancel' : 'Back'}</button><button type="submit" className="button primary">{isLast ? <><Check size={16} /> Save {active.toLowerCase()}</> : <>Continue <ChevronRight size={15} /></>}</button></div>
  </form></div>
}

function ModulePlaceholder({ title, onAdd, notify }: { title: Module; onAdd: () => void; notify: (m: string) => void }) {
  const copy: Record<string, [string, string, string]> = { Registration: ['Registrations', 'Review and manage student registrations, documents and batch allocation.', 'registration'], Fees: ['Fee management', 'Track collections, pending dues, instalments and payment receipts.', 'payment'], Students: ['Students', 'Manage student profiles, batches, attendance and academic records.', 'student'], Courses: ['Courses', 'Manage your institute catalogue, batches, trainers and capacity.', 'course'], Reports: ['Reports', 'Understand institute performance with detailed operational reports.', 'report'], 'Users & Staff': ['Users & staff', 'Manage team access, roles and staff assignments across branches.', 'user'], Settings: ['Settings', 'Configure your institute workspace, branches, notifications and preferences.', 'setting'], 'Random Call': ['Random call', 'Pick a lead and make every conversation count with a focused call queue.', 'call'], 'Enquiry Update': ['Enquiry update', 'Keep follow-up notes, outcomes and ownership up to date.', 'update'], 'Registration Update': ['Registration update', 'Update registration details, documents and payment history.', 'update'] }
  const [heading, description, kind] = copy[title]
  const rows = kind === 'payment' ? [['REC-2048', 'Aarav Mehta', 'Full Stack Development', '₹18,500', '24 Sep 2024', 'Paid'], ['REC-2047', 'Ananya Iyer', 'Data Science', '₹24,000', '23 Sep 2024', 'Partial'], ['REC-2046', 'Kabir Shah', 'UI/UX Design', '₹12,500', '22 Sep 2024', 'Pending'], ['REC-2045', 'Ishita Rao', 'Digital Marketing', '₹15,000', '21 Sep 2024', 'Paid']] : kind === 'course' ? [['CRS-018', 'Full Stack Development', 'Bandra West', '120 seats', 'Priya S.', 'Active'], ['CRS-017', 'Data Science', 'Andheri', '80 seats', 'Rahul K.', 'Active'], ['CRS-016', 'UI/UX Design', 'Powai', '60 seats', 'Amit R.', 'Draft'], ['CRS-015', 'Digital Marketing', 'Bandra West', '90 seats', 'Priya S.', 'Active']] : [['STU-2846', 'Aarav Mehta', 'Full Stack Development', 'Bandra West', '24 Sep 2024', 'Active'], ['STU-2845', 'Ananya Iyer', 'Data Science', 'Andheri', '23 Sep 2024', 'Active'], ['STU-2844', 'Kabir Shah', 'UI/UX Design', 'Powai', '22 Sep 2024', 'On hold'], ['STU-2843', 'Ishita Rao', 'Digital Marketing', 'Bandra West', '21 Sep 2024', 'Active']]
  const headers = kind === 'payment' ? ['Receipt ID', 'Student', 'Course', 'Amount', 'Payment date', 'Status'] : kind === 'course' ? ['Course ID', 'Course name', 'Branch', 'Capacity', 'Trainer', 'Status'] : ['Record ID', 'Student', 'Course', 'Branch', 'Created on', 'Status']
  const statData = kind === 'payment' ? [['Collected this month', '₹48.6L', 'text-green'], ['Pending dues', '₹8.4L', 'text-amber'], ['Receipts issued', '1,248', 'text-blue'], ['Collection rate', '86.4%', 'text-green']] : [['Total records', '2,846', ''], ['Active this month', '186', 'text-blue'], ['Needs attention', '24', 'text-amber'], ['Growth', '+12.8%', 'text-green']]
  return <section className="page-container table-page"><div className="page-heading"><div><p className="eyebrow">Workspace / {title}</p><h1>{heading}</h1><p className="subheading">{description}</p></div><div className="heading-actions"><button className="button secondary" onClick={() => notify('Report exported')}><Download size={16} /> Export</button><button className="button primary" onClick={onAdd}><Plus size={17} /> Add {kind}</button></div></div><div className="table-summary">{statData.map(([label, value, tone]) => <div key={label}><strong className={tone}>{value}</strong><span>{label}</span></div>)}</div><div className="panel table-panel"><div className="table-toolbar"><div className="table-search"><Search size={16} /><input placeholder={`Search ${heading.toLowerCase()}...`} /></div><div className="filter-actions"><button className="filter-button"><Filter size={15} /> Filters <span>2</span></button><button className="filter-button">All branches <ChevronDown size={14} /></button><button className="filter-button">All statuses <ChevronDown size={14} /></button></div></div><div className="table-scroll"><table><thead><tr><th><input type="checkbox" aria-label="Select all" /></th>{headers.map((header) => <th key={header}>{header}</th>)}<th /></tr></thead><tbody>{rows.map((row) => <tr key={row[0]}><td><input type="checkbox" aria-label={`Select ${row[1]}`} /></td>{row.map((cell, index) => <td key={`${row[0]}-${index}`}>{index === 0 ? <strong className="id-text">{cell}</strong> : index === row.length - 1 ? <StatusBadge status={cell} /> : cell}</td>)}<td><div className="row-actions"><button className="row-action" onClick={() => notify(`${row[1]} opened`)} aria-label={`View ${row[1]}`}><Eye size={15} /></button><button className="row-action" onClick={() => notify(`Editing ${row[1]}`)} aria-label={`Edit ${row[1]}`}><Edit3 size={14} /></button><button className="row-action row-action-more" onClick={() => notify(`${row[1]} actions opened`)} aria-label={`More actions for ${row[1]}`}><MoreHorizontal size={15} /></button></div></td></tr>)}</tbody></table></div><div className="pagination"><span>Showing 1–4 of 2,846 records</span><div><button className="page-btn"><ChevronLeft size={14} /></button><button className="page-btn current">1</button><button className="page-btn">2</button><button className="page-btn"><ChevronRight size={14} /></button></div></div></div><div className="workspace-grid"><div className="panel workspace-tip"><div className="quick-icon violet"><Sparkles size={17} /></div><div><h2>Keep your workspace up to date</h2><p>Use filters, exports and quick actions to keep every record moving through the institute workflow.</p></div><button className="text-button" onClick={() => notify('Activity feed opened')}>View activity <ChevronRight size={14} /></button></div><div className="panel mini-panel"><span className="eyebrow">Last sync</span><strong>Today, 10:42 AM</strong><span>All branch data is up to date</span></div></div></section>
}

