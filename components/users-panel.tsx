'use client'
import { SalaryParts, type SalaryKey } from '@/components/salary-parts'
import Link from 'next/link'
import { EmployeeForm, ShiftDays, type HrCan } from '@/components/hr-employees'
import type { EmployeeRow } from '@/modules/hr/employees'
import { formatShift } from '@/modules/hr/days'

import { useState, useTransition } from 'react'
import { Building2, KeyRound, Plus, Power, PowerOff, ShieldCheck, X, IdCard, CalendarClock } from 'lucide-react'
import { createPartnerAction } from '@/app/b2b-actions'
import { createUserAction, deleteUserAction, resetUserPasswordAction, setHomeBranchAction, setStaffAccessAction, setUserActiveAction, setUserRolesAction, shareStaffAction, unshareStaffAction, type NewMember } from '@/app/actions'

import { DeleteButton } from '@/components/delete-button'
import { Err, Modal } from '@/components/modal'
import { ListToolbar, SortTh } from '@/components/list-toolbar'
import { Pager } from '@/components/pager'
import { useLocalList } from '@/components/use-local-list'
import type { StaffRow } from '@/modules/users/service'
import { useNavRouter } from '@/components/nav-progress'
import { useSelection } from '@/components/use-selection'
import { SelectAllTh, SelectTd } from '@/components/bulk-bar'
import { UsersBulk, useBulkAllowed } from '@/components/list-bulk'
import { bulkDeleteUsersAction } from '@/app/bulk-actions'
import { PhoneInput } from '@/components/phone-input'
import { dateFormat } from '@/lib/date-format'

const fmtDMY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })

/** A role this viewer may hand out (computed on the server: no privilege escalation). */
export type RoleOpt = { key: string; name: string; kind: string; description: string | null; grantable: boolean; /** works without a branch */ noBranch?: boolean; /** runs online batches (Online students): head office picks its branches */ online?: boolean }

export function UsersPanel({ rows, hr = [], hrCan, today = '', roles, branches, isSuper, canCreate, canStaffLogins = canCreate, canPartner = false, canHr = false, canHrRoles = false, canLeave = false, canPay = false, openAdd = false, presetCard = '', canEdit, can = { roles: canEdit, password: canEdit, status: canEdit, delete: canEdit }, canBranches, currentUserId, actingBranchId, canProfile = false, notify }: {
  /** "See staff performance": the name opens the person's page */
  canProfile?: boolean

  rows: StaffRow[]; roles: RoleOpt[]; branches: { id: string; code: string; name: string; status?: string }[]; isSuper: boolean; canCreate: boolean; canEdit: boolean
  /** each power over a login is its own tick (Users & staff) */
  can?: { roles: boolean; password: boolean; status: boolean; delete: boolean }
  /** Head office: may add or remove the other branches a staff member works in. */
  canBranches: boolean
  currentUserId: string; actingBranchId: string | null; notify: (m: string) => void
  /** "Add staff" (any role) vs only "Add employees" (HR: role Employee with an HR profile) */
  canStaffLogins?: boolean; canHr?: boolean; canLeave?: boolean; canPay?: boolean
  /** HR "Any role for new employees": Add staff offers every staff role (never Super Admin), not only Employee */
  canHrRoles?: boolean
  /** B2B "Onboard partners": a B2B partner can be added here too (made exactly as on the B2B Partners page) */
  canPartner?: boolean
  /** HR ("See" in HR): each person's employee profile, shown and edited in this same list */
  hr?: EmployeeRow[]; hrCan?: HrCan; today?: string
  /** opened from HR → Employees (a tapped card): the Add staff form opens with the card filled in */
  openAdd?: boolean; presetCard?: string
}) {
  const router = useNavRouter()
  const [adding, setAdding] = useState(openAdd && canCreate)
  const [editing, setEditing] = useState<StaffRow | null>(null)
  const [hrEdit, setHrEdit] = useState<EmployeeRow | null>(null)
  const [hrShifts, setHrShifts] = useState<EmployeeRow | null>(null)
  const hrOf = new Map(hr.map((e) => [e.userId, e]))
  const showHr = hr.length > 0
  const [branching, setBranching] = useState<StaffRow | null>(null)
  const [created, setCreated] = useState<NewMember | null>(null)
  const [pending, start] = useTransition()
  const [resetInfo, setResetInfo] = useState<{ email: string; tempPassword: string } | null>(null)
  const label = (k: string) => roles.find((r) => r.key === k)?.name ?? k
  const grantable = roles.filter((r) => r.grantable && r.kind !== 'student' && r.kind !== 'partner')
  // the roles Add staff offers: staff roles (with "Add"), and the B2B partner for whoever onboards partners
  const addable = [...(canStaffLogins ? grantable : canHrRoles ? roles.filter((r) => r.kind === 'staff') : []), ...roles.filter((r) => r.key === 'b2b_partner' && canPartner)]
  const branchOf = (u: StaffRow) => (u.branchCode ? `${u.branchCode} — ${u.branchName}` : 'Head office')
  // a branch changes only the logins made in the branch; head office's own (and those it made for the branch) stay locked
  const mayChange = (u: StaffRow) => isSuper || u.branchMade
  const list = useLocalList(rows, {
    text: (u) => `${u.name} ${u.email} ${u.phone ?? ''} ${u.roles.map(label).join(' ')}`,
    filters: {
      role: (u, v) => u.roles.includes(v as StaffRow['roles'][number]),
      branch: (u, v) => (v === 'ho' ? !u.branchCode : u.branchCode === v || u.alsoBranches.some((b) => b.code === v)),
      status: (u, v) => (v === 'active' ? u.isActive : v === 'inactive' ? !u.isActive : v === 'never' ? !u.lastLoginAt : true),
    },
    date: (u) => u.createdAt,
    sorts: { name: (u) => u.name, email: (u) => u.email, branch: (u) => branchOf(u), status: (u) => (u.isActive ? 0 : 1), joined: (u) => u.createdAt, login: (u) => u.lastLoginAt },
  })
  const branchOpts = [...new Map(rows.map((u) => [u.branchCode ?? 'ho', branchOf(u)])).entries()].map(([value, l]) => ({ value, label: l })).sort((a, b) => a.label.localeCompare(b.label))
  // ticking rows for a bulk action: export, switch off / on, delete (the same logins the row buttons work on)
  const canExportPicked = useBulkAllowed('staff')
  const bulkStatus = canEdit && can.status, bulkDel = canEdit && can.delete
  const picks = useBulkAllowed('staff', bulkStatus, bulkDel)
  const sel = useSelection(list.rows, (u) => u.id, [list.query, list.page], (u) => canExportPicked || (u.id !== currentUserId && mayChange(u)))

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Users &amp; staff</p><h1>Users &amp; staff</h1><p className="subheading">A person can hold several roles (e.g. Counselor + Telecaller + Branch Manager) and gets everything those roles allow.</p></div>
        <div className="heading-actions">{canCreate && <button className="button primary" onClick={() => setAdding(true)}><Plus size={17} /> Add staff</button>}</div>
      </div>
      <div className="panel table-panel">
        <ListToolbar list={list} exportList="staff" placeholder="Search name, e-mail, phone or role…" dateLabel="Added"
          filters={[
            { key: 'role', label: 'Role', options: roles.map((r) => ({ value: r.key, label: r.name })) },
            ...(branchOpts.length > 1 ? [{ key: 'branch', label: 'Branch', options: branchOpts }] : []),
            { key: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'never', label: 'Never signed in' }] },
          ]}
          sorts={[
            { key: 'name', label: 'Name A–Z', dir: 'asc' }, { key: 'name', label: 'Name Z–A', dir: 'desc' }, { key: 'email', label: 'E-mail', dir: 'asc' },
            { key: 'branch', label: 'Branch', dir: 'asc' }, { key: 'joined', label: 'Newest first', dir: 'desc' }, { key: 'joined', label: 'Oldest first', dir: 'asc' },
            { key: 'login', label: 'Last sign-in, latest', dir: 'desc' },
          ]} />
        {picks && <UsersBulk sel={sel} canExport={canExportPicked} canStatus={bulkStatus} del={bulkDel ? bulkDeleteUsersAction : undefined} label={(id) => rows.find((u) => u.id === id)?.name ?? ''} notify={notify} onDone={() => router.refresh()} />}
        <div className="table-scroll">
          <table>
            <thead><tr>{picks && <SelectAllTh sel={sel} />}<SortTh list={list} k="name">Name</SortTh><SortTh list={list} k="email">Email</SortTh><th>Roles</th>{showHr && <th>Employee</th>}<SortTh list={list} k="branch">Branch</SortTh><SortTh list={list} k="status">Status</SortTh><th /></tr></thead>
            <tbody>
              {list.rows.map((u) => (
                <tr key={u.id} className={sel.isOn(u.id) ? 'row-picked' : undefined}>
                  {picks && <SelectTd sel={sel} id={u.id} label={u.name} disabled={!sel.canPick(u)} />}
                  <td>{canProfile && !u.roles.includes('student') ? <Link href={`/users/${u.id}`} prefetch={false} className="lead-name-link" title="Open: everything this person did (leads, admissions, classes, students…)"><strong>{u.name}</strong></Link> : <strong>{u.name}</strong>}{u.phone && <small style={{ display: 'block' }}>{u.phone}</small>}</td>
                  <td>{u.email}</td>
                  <td style={{ whiteSpace: 'normal', maxWidth: 260 }}>{u.roles.map(label).join(', ')}{u.roles.some((k) => roles.find((r) => r.key === k)?.online) && <small style={{ display: 'block', marginTop: 3 }} title="The branches whose online students and trainers this person looks after">Online for: {u.onlineBranchIds.length ? u.onlineBranchIds.map((id) => branches.find((b) => b.id === id)?.code ?? 'other').join(', ') : 'all branches'}</small>}</td>
                  {showHr && <td style={{ whiteSpace: 'normal', maxWidth: 220 }}>{(() => { const e = hrOf.get(u.id); return e ? (<div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                    <div><strong className="mono">{e.empCode}</strong>{e.headOffice && <span className="status-badge status-blue" style={{ marginLeft: 6 }} title="Core employee: under head office (leaves, corrections and pay are head office’s)">Core</span>}{e.isManager && <span className="status-badge status-slate" style={{ marginLeft: 6 }} title="Manager: gives tasks to the staff of every branch">Manager</span>}{e.cardUid ? <small style={{ display: 'block' }} className="mono">Card {e.cardUid}</small> : <small style={{ display: 'block', color: '#b45309' }}>No card</small>}<small style={{ display: 'block' }}>{formatShift({ start: e.shiftStart, end: e.shiftEnd, breakStart: e.breakStart, breakEnd: e.breakEnd })}{e.designation ? ` · ${e.designation}` : ''}</small></div>
                    {hrCan && (hrCan.update || hrCan.leave || hrCan.pii) && <button type="button" className="filter-button icon-only" title="Employee details: code, card, shift, dates, personal file" aria-label={`Employee details of ${u.name}`} onClick={() => setHrEdit(e)}><IdCard size={14} /></button>}
                    {hrCan?.update && <button type="button" className="filter-button icon-only" title="Special shifts on some days" aria-label={`Special shifts of ${u.name}`} onClick={() => setHrShifts(e)}><CalendarClock size={14} /></button>}
                  </div>) : <small style={{ color: '#8b98aa' }}>—</small> })()}</td>}
                  <td style={{ whiteSpace: 'normal', maxWidth: 220 }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                      <div>{branchOf(u)}{u.alsoBranches.length > 0 && <small style={{ display: 'block', marginTop: 3 }} title={u.alsoBranches.map((b) => `${b.code} — ${b.name}`).join(', ')}>Also works in: {u.alsoBranches.map((b) => b.code).join(', ')}</small>}</div>
                      {canBranches && u.branchId && !u.roles.includes('student') && <button type="button" className="filter-button icon-only" title="See and change the branches this person works in" aria-label={`Branches of ${u.name}`} onClick={() => setBranching(u)}><Building2 size={14} /></button>}
                    </div>
                  </td>
                  <td><span className={`status-badge ${u.isActive ? 'status-green' : 'status-slate'}`}><span className="status-dot" />{u.isActive ? 'Active' : 'Inactive'}</span><small style={{ display: 'block', marginTop: 3 }}>{u.lastLoginAt ? `Last sign-in ${fmtDMY(new Date(u.lastLoginAt))}` : 'Never signed in'}</small></td>
                  <td>{canEdit && u.id !== currentUserId && !mayChange(u) && <small style={{ color: '#8b98aa' }} title="Only head office can change this login">Made by head office</small>}
                    {canEdit && u.id !== currentUserId && mayChange(u) && (<div style={{ display: 'flex', gap: 6 }}>
                    {can.roles && !u.roles.includes('student') && <button type="button" className="filter-button icon-only" disabled={pending} title="Edit roles" aria-label={`Edit roles of ${u.name}`} onClick={() => setEditing(u)}><ShieldCheck size={14} /></button>}
                    {can.password && <button type="button" className="filter-button icon-only" disabled={pending} title="Reset password" aria-label={`Reset password of ${u.name}`} onClick={() => start(async () => { const r = await resetUserPasswordAction(u.id); if (r.ok) setResetInfo(r.data!); else notify(r.error) })}><KeyRound size={14} /></button>}
                    {can.status && <button type="button" className={`filter-button icon-only${u.isActive ? ' danger' : ''}`} disabled={pending} title={u.isActive ? 'Deactivate' : 'Activate'} aria-label={`${u.isActive ? 'Deactivate' : 'Activate'} ${u.name}`} onClick={() => start(async () => { const r = await setUserActiveAction(u.id, !u.isActive); notify(r.ok ? (u.isActive ? 'User deactivated' : 'User activated') : r.error) })}>{u.isActive ? <PowerOff size={14} /> : <Power size={14} />}</button>}
                    {can.delete && <DeleteButton what={`Login of ${u.name}`} run={() => deleteUserAction(u.id)} onDone={() => router.refresh()} />}
                  </div>)}</td>
                </tr>
              ))}
              {!list.rows.length && <tr><td colSpan={(picks ? 7 : 6) + (showHr ? 1 : 0)} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{list.filtered ? 'No staff match these filters.' : 'No staff yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager size={list.size} setSize={list.setSize} page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={false} setPage={list.setPage} noun="people" />
      </div>
      {adding && <StaffForm roles={addable} branches={branches} isSuper={isSuper} defaultBranch={actingBranchId} onClose={() => setAdding(false)} onCreated={(c) => { setAdding(false); setCreated(c) }} canStaffLogins={canStaffLogins || canHrRoles || canPartner} startAsEmployee={!canStaffLogins && canHrRoles} canHr={canHr} canLeave={canLeave} canPay={canPay} presetCard={presetCard} />}
      {branching && <BranchesForm user={branching} branches={branches} onClose={() => setBranching(null)} notify={notify} onChanged={() => router.refresh()} />}
      {hrEdit && hrCan && <EmployeeForm row={hrEdit} can={hrCan} isSuper={isSuper} onClose={() => setHrEdit(null)} onDone={() => { setHrEdit(null); router.refresh() }} />}
      {hrShifts && <ShiftDays emp={hrShifts} today={today} onClose={() => setHrShifts(null)} />}
      {editing && <RolesForm user={editing} roles={grantable} branches={isSuper ? branches : []} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); notify(m); router.refresh() }} />}
      {resetInfo && (
        <Modal title="Password reset" onClose={() => setResetInfo(null)}>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Give <strong>{resetInfo.email}</strong> this one-time password. They will be asked to choose their own at next sign-in, and any open session of theirs has been signed out.</p>
          <div className="review-card"><code style={{ fontSize: 14, userSelect: 'all' }}>{resetInfo.tempPassword}</code></div>
          <div className="modal-actions"><button className="button primary" onClick={() => setResetInfo(null)}>Done</button></div>
        </Modal>
      )}
      {created && (
        <Modal title="Team member added" onClose={() => setCreated(null)}>
          {created.status === 'emailed' && <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Their login (sign-in link, username and one-time password) was e-mailed to <strong>{created.email}</strong>.</p>}
          {created.status === 'pending_activation' && <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Their branch is still being set up. <strong>{created.email}</strong> gets their login by e-mail when the branch is activated.</p>}
          {created.partner && (<>
            <p className="section-hint" style={{ margin: '-8px 0 12px' }}>B2B partner added. Share their login now: <strong>{created.email}</strong> and this one-time password (shown only once). They sign in to the partner portal and are listed on B2B Partners.</p>
            <div className="review-card" style={{ justifyContent: 'space-between' }}><code style={{ fontSize: 14, userSelect: 'all' }}>{created.tempPassword}</code></div>
          </>)}
          {created.status === 'show' && !created.partner && (<>
            <p className="section-hint" style={{ margin: '-8px 0 12px' }}>The e-mail could not be sent{created.error ? ` (${created.error})` : ''}. Share this one-time password with <strong>{created.email}</strong> now. It is shown only once.</p>
            <div className="review-card" style={{ justifyContent: 'space-between' }}><code style={{ fontSize: 14, userSelect: 'all' }}>{created.tempPassword}</code></div>
          </>)}
          <div className="modal-actions"><button className="button primary" onClick={() => setCreated(null)}>Done</button></div>
        </Modal>
      )}
    </section>
  )
}

function RolePicks({ roles, picked, setPicked }: { roles: RoleOpt[]; picked: string[]; setPicked: (k: string[]) => void }) {
  return (
    <div style={{ gridColumn: '1 / -1' }}>
      <span style={{ fontSize: 10, fontWeight: 600, color: '#58677c' }}>Roles (tick one or more)<span className="required-mark">*</span></span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 6, marginTop: 6 }}>
        {roles.map((r) => (
          <label key={r.key} title={r.description ?? ''} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11, fontWeight: 500 }}>
            <input type="checkbox" checked={picked.includes(r.key)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.key] : picked.filter((k) => k !== r.key))} />{r.name}
          </label>
        ))}
      </div>
    </div>
  )
}

/** Online Academic Manager: the branches whose online students (and their trainers) they look after; none = every branch. */
function OnlineBranches({ branches, value, onChange }: { branches: { id: string; code: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const flip = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  return (
    <div style={{ gridColumn: '1 / -1', marginTop: 12, padding: 12, borderRadius: 10, background: '#eef2ff', border: '1px solid #c7d2fe' }}>
      <span><strong>Online manager for</strong> <small className="section-hint">{value.length ? `${value.length} branch${value.length === 1 ? '' : 'es'}: only their online students and trainers are shown` : 'All branches: every online student and trainer'}</small></span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 6, marginTop: 8 }}>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11, fontWeight: 600 }}><input type="checkbox" checked={!value.length} onChange={() => onChange([])} />All branches</label>
        {branches.map((b) => (
          <label key={b.id} title={b.name} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11, fontWeight: 500 }}>
            <input type="checkbox" checked={value.includes(b.id)} onChange={() => flip(b.id)} />{b.name}{b.code ? ` (${b.code})` : ''}
          </label>
        ))}
      </div>
    </div>
  )
}

function StaffForm({ roles, branches, isSuper, defaultBranch, onClose, onCreated, canStaffLogins = true, startAsEmployee = false, canHr = false, canLeave = false, canPay = false, presetCard = '' }: {
  roles: RoleOpt[]; branches: { id: string; code: string; name: string }[]; isSuper: boolean; defaultBranch: string | null
  onClose: () => void; onCreated: (c: NewMember) => void
  canStaffLogins?: boolean; startAsEmployee?: boolean; canHr?: boolean; canLeave?: boolean; canPay?: boolean; presetCard?: string
}) {
  const [picked, setPickedRaw] = useState<string[]>(canStaffLogins && !startAsEmployee ? [] : ['employee'])
  // B2B Partner is a role of its own: picking it drops the staff roles, picking a staff role drops it
  const setPicked = (keys: string[]) => setPickedRaw((cur) => {
    const added = keys.filter((k) => !cur.includes(k))
    if (added.includes('b2b_partner')) return ['b2b_partner']
    if (added.length && cur.includes('b2b_partner')) return keys.filter((k) => k !== 'b2b_partner')
    return keys
  })
  const partner = picked.length === 1 && picked[0] === 'b2b_partner'
  // one source of truth: every staff login of a branch is an employee (the database gives it its HR profile); only the
  // kiosk's own login is not. The HR details below are filled in here, by whoever may add employees.
  const kioskOnly = picked.length > 0 && picked.every((k) => k === 'attendance_kiosk')
  const isEmp = canHr && !kioskOnly && !picked.some((k) => roles.find((r) => r.key === k)?.kind === 'super')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [pay, setPay] = useState<Record<SalaryKey, string>>({ total: '', basic: '', hra: '', conveyance: '', fuel: '', allowances: '', pf: '', esi: '', profTax: '', tds: '' })
  const [payMode, setPayMode] = useState('bank')
  const superPicked = picked.some((k) => roles.find((r) => r.key === k)?.kind === 'super')
  const [onlineFor, setOnlineFor] = useState<string[]>([])
  const onlinePicked = isSuper && !superPicked && picked.some((k) => roles.find((r) => r.key === k)?.online)
  // only roles that work without a branch (Campus Coordinator…): the branch is optional
  const branchFree = picked.length > 0 && picked.every((k) => roles.find((r) => r.key === k)?.noBranch)
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    if (!picked.length) return setError('Tick at least one role')
    const g = (k: string) => String(fd.get(k) ?? '').trim()
    if (partner) {
      start(async () => {
        const res = await createPartnerAction({ businessName: g('businessName'), contactPerson: g('name'), phone: g('phone'), email: g('email'), address: g('address') || null, city: g('city') || null, state: g('state') || null, gstNo: g('gstNo') || null, commissionPct: g('commissionPct') || null })
        if (!res.ok) return setError(res.error)
        onCreated({ email: res.data!.email, status: 'show', tempPassword: res.data!.password, partner: true })
      })
      return
    }
    const hr = isEmp ? { empCode: g('empCode'), cardUid: g('cardUid') || null, designation: g('designation') || null, department: g('department') || null, joiningDate: g('joiningDate') || null, shiftStart: g('shiftStart'), shiftEnd: g('shiftEnd'), breakStart: g('breakStart') || null, breakEnd: g('breakEnd') || null, paidLeavesYear: g('paidLeavesYear') || null,
      attendanceMode: (g('attendanceMode') || 'both') as 'card' | 'face' | 'both', isManager: fd.get('isManager') === 'on' } : null
    const n = (k: SalaryKey) => Number(pay[k] || 0)
    const earn = n('basic') + n('hra') + n('conveyance') + n('fuel') + n('allowances')
    const salary = isEmp && canPay && (pay.total || earn) ? { basic: n('basic'), hra: n('hra'), conveyance: n('conveyance'), fuel: n('fuel'), allowances: n('allowances'), pf: n('pf'), esi: n('esi'), profTax: n('profTax'), tds: n('tds'), payMode: payMode as 'bank' | 'cash' | 'upi' | 'cheque' } : null
    if (salary && pay.total && Math.round(n('total')) !== Math.round(earn)) return setError(`Salary: the parts add up to ₹${earn.toLocaleString('en-IN')}, not the total ₹${n('total').toLocaleString('en-IN')}. Press “Split the total” or correct a part.`)
    start(async () => {
      const res = await createUserAction({ name: String(fd.get('name') ?? ''), email: String(fd.get('email') ?? ''), phone: String(fd.get('phone') ?? '') || null, roles: picked, branchId: String(fd.get('branch') ?? '') || null, onlineBranchIds: onlinePicked ? onlineFor : [] }, hr, salary)
      if (!res.ok) return setError(res.error)
      onCreated(res.data!)
    })
  }
  return (
    <Modal title="Add staff" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>Full name<span className="required-mark">*</span><input name="name" required /></label>
          <label>Email<span className="required-mark">*</span><input name="email" type="email" required autoComplete="off" /></label>
          <label>Phone<PhoneInput name="phone" strict /></label>
          {isSuper && !superPicked && !partner && (branchFree ? (
            <label key="free">Branch / centre <small>(not needed)</small><select name="branch" defaultValue=""><option value="">No branch: works for the whole institute</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>
          ) : (
            <label key="branch">Branch / centre<span className="required-mark">*</span><select name="branch" required defaultValue={defaultBranch ?? ''}><option value="" disabled>Select branch</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>
          ))}
          {canStaffLogins ? <RolePicks roles={roles} picked={picked} setPicked={setPicked} /> : <p className="subheading" style={{ gridColumn: '1 / -1' }}>Role: <strong>Employee</strong> (their own attendance, leaves, tasks and weekly report). Other roles are given by someone who may add staff.</p>}
          {onlinePicked && <OnlineBranches branches={branches} value={onlineFor} onChange={setOnlineFor} />}
        </div>
        {partner && (
          <fieldset className="form-grid" style={{ marginTop: 14, border: '1px solid var(--line, #e5e7eb)', borderRadius: 12, padding: '10px 14px' }}>
            <legend style={{ padding: '0 6px', fontWeight: 600 }}>B2B partner</legend>
            <p className="subheading" style={{ gridColumn: '1 / -1', margin: 0 }}>Full name above is the contact person; the e-mail is their login to the partner portal. They are listed on B2B Partners (not in this staff list).</p>
            <label>Business name<span className="required-mark">*</span><input name="businessName" required minLength={2} maxLength={150} /></label>
            <label>GST no.<input name="gstNo" maxLength={30} /></label>
            <label>City<input name="city" maxLength={80} /></label>
            <label>State<input name="state" maxLength={80} /></label>
            <label style={{ gridColumn: '1 / -1' }}>Address<input name="address" maxLength={300} /></label>
            <label>Commission %<input name="commissionPct" type="number" min={0} max={100} step={0.5} placeholder="Default %" /></label>
          </fieldset>
        )}
        {canHr && picked.length > 0 && !partner && (
          <fieldset className="form-grid" style={{ marginTop: 14, border: '1px solid var(--line, #e5e7eb)', borderRadius: 12, padding: '10px 14px' }}>
            <legend style={{ padding: '0 6px', fontWeight: 600 }}>Employee (HR)</legend>
            {!isEmp ? <p className="subheading" style={{ gridColumn: '1 / -1' }}>{kioskOnly ? 'The kiosk’s own login is not an employee.' : 'Head office logins are not employees of a branch.'}</p> : <>
              <label>Employee code<input name="empCode" placeholder="Left empty: made for you, e.g. TST-004" /></label>
              <label>RFID card<input name="cardUid" defaultValue={presetCard} placeholder="Tap it on a reader, or type it" /></label>
              <label>Designation<input name="designation" /></label>
              <label>Department<input name="department" /></label>
              <label>Joining date<input name="joiningDate" type="date" /></label>
              <label>Shift starts<span className="required-mark">*</span><input name="shiftStart" type="time" required defaultValue="09:00" /></label>
              <label>Shift ends<span className="required-mark">*</span><input name="shiftEnd" type="time" required defaultValue="18:00" /></label>
              <label>Free time from<input name="breakStart" type="time" /><small className="reg-note">Optional gap in the shift, e.g. 4 - 6 PM in 9 AM - 8 PM</small></label>
              <label>Free time to<input name="breakEnd" type="time" /></label>
              {canLeave && <label>Paid leaves a year<input name="paidLeavesYear" type="number" min={0} max={365} step={0.5} placeholder="Branch’s number" /></label>}
              <label>Attendance by<select name="attendanceMode" defaultValue="both"><option value="both">Card or face</option><option value="card">Card only</option><option value="face">Face only</option></select></label>
              <label className="checkbox-row" style={{ alignSelf: 'end', whiteSpace: 'normal' }}><input type="checkbox" name="isManager" /> <span><strong>Manager</strong>: gives tasks to the staff of every branch</span></label>
              {canPay && <SalaryParts pay={pay} setPay={setPay} payMode={payMode} setPayMode={setPayMode} />}
            </>}
          </fieldset>
        )}
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Creating…' : 'Create account'}</button></div>
      </form>
    </Modal>
  )
}

function RolesForm({ user, roles, branches = [], onClose, onDone }: { user: StaffRow; roles: RoleOpt[]; branches?: { id: string; code: string; name: string; status?: string }[]; onClose: () => void; onDone: (m: string) => void }) {
  const [picked, setPicked] = useState<string[]>(user.roles)
  const [branch, setBranch] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const shown = roles.concat(user.roles.filter((k) => !roles.some((r) => r.key === k)).map((k) => ({ key: k, name: k, kind: 'staff', description: 'You cannot grant this role', grantable: false })))
  // a login without a branch (head office) given a role that needs one: pick the branch they work in, saved with the roles
  const needing = user.branchId ? [] : picked.map((k) => shown.find((r) => r.key === k)).filter((r): r is RoleOpt => !!r && r.kind !== 'super' && !r.noBranch)
  const askBranch = needing.length > 0
  // head office: the branches of an Online Academic Manager
  const [onlineFor, setOnlineFor] = useState<string[]>(user.onlineBranchIds)
  const onlinePicked = branches.length > 0 && picked.some((k) => shown.find((r) => r.key === k)?.online)
  return (
    <Modal title={`Roles · ${user.name}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Changes apply on their next click; no need to sign out.</p>
      <div className="form-grid"><RolePicks roles={shown} picked={picked} setPicked={setPicked} /></div>
      {askBranch && (branches.length ? (
        <label style={{ display: 'grid', gap: 4, marginTop: 12, padding: 12, borderRadius: 10, background: '#eef2ff', border: '1px solid #c7d2fe' }}>
          <span><strong>Branch they work in</strong><span className="required-mark">*</span> <small className="section-hint">{user.name} has no branch yet; {needing.map((r) => r.name).join(', ')} {needing.length === 1 ? 'needs' : 'need'} one. It becomes their home branch.</small></span>
          <select value={branch} onChange={(e) => { setBranch(e.target.value); setError('') }}>
            <option value="">Pick a branch…</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{b.code ? ` (${b.code})` : ''}{b.status && b.status !== 'active' ? ' · not active yet' : ''}</option>)}
          </select>
        </label>
      ) : <p className="text-red" style={{ margin: '12px 0 0', fontSize: 13 }}>{user.name} has no branch, and {needing.map((r) => r.name).join(', ')} {needing.length === 1 ? 'needs' : 'need'} one: only head office can give them a branch.</p>)}
      {onlinePicked && <OnlineBranches branches={branches} value={onlineFor} onChange={setOnlineFor} />}
      <Err msg={error} />
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={pending || !picked.length || (askBranch && !branch)} onClick={() => start(async () => {
          const r = await setUserRolesAction(user.id, picked, askBranch ? branch : null, onlinePicked ? onlineFor : undefined)
          if (!r.ok) return setError(r.error)
          onDone(askBranch ? `Roles updated for ${user.name}, now in ${branches.find((b) => b.id === branch)?.name ?? 'the branch'}` : `Roles updated for ${user.name}`)
        })}>{pending ? 'Saving…' : askBranch ? 'Save roles & branch' : 'Save roles'}</button>
      </div>
    </Modal>
  )
}

/** The branches a staff member works in: their home branch (fixed) and the others they are shared with. Head office. */
function BranchesForm({ user, branches, onClose, notify, onChanged }: {
  user: StaffRow; branches: { id: string; code: string; name: string; status?: string }[]; onClose: () => void; notify: (m: string) => void; onChanged: () => void
}) {
  // a branch still being set up: they are assigned, but it is not a working branch (nothing to switch to) until it is activated
  const notActive = (id: string) => { const s = branches.find((x) => x.id === id)?.status; return !!s && s !== 'active' }
  const [also, setAlso] = useState(user.alsoBranches)
  const [home, setHome] = useState(branches.find((b) => b.id === user.branchId) ?? { id: user.branchId!, code: user.branchCode ?? '', name: user.branchName ?? '' })
  const [pick, setPick] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const free = branches.filter((b) => b.id !== home.id && !also.some((a) => a.id === b.id))
  const add = () => start(async () => {
    setError('')
    const b = branches.find((x) => x.id === pick)
    if (!b) return
    const r = await shareStaffAction(b.id, user.id)
    if (!r.ok) return setError(r.error)
    setAlso([...also, { ...b, access: r.data!.access }].sort((x, y) => x.code.localeCompare(y.code))); setPick(''); notify(notActive(b.id) ? `${user.name} is assigned to ${b.name}, but can switch to it only once it is activated (Branches)` : `${user.name} now also works in ${b.name}`); onChanged()
  })
  const remove = (b: { id: string; name: string }) => start(async () => {
    setError('')
    const r = await unshareStaffAction(b.id, user.id)
    if (!r.ok) return setError(r.error)
    setAlso(also.filter((a) => a.id !== b.id)); notify(`${user.name} no longer works in ${b.name}`); onChanged()
  })
  // in a branch they are shared with they see only their own work, unless given full access there
  const setAccess = (b: { id: string; name: string }, access: 'own' | 'full') => start(async () => {
    setError('')
    const r = await setStaffAccessAction(b.id, user.id, access)
    if (!r.ok) return setError(r.error)
    setAlso(also.map((a) => (a.id === b.id ? { ...a, access } : a))); notify(`${user.name}: ${access === 'full' ? 'full access' : 'own work only'} in ${b.name}`); onChanged()
  })
  /** `b` becomes the home branch; the old home stays an extra branch (`keepOld`) or is left. */
  const makeHome = (b: { id: string; code: string; name: string }, keepOld: boolean) => start(async () => {
    setError('')
    const r = await setHomeBranchAction(user.id, b.id, keepOld)
    if (!r.ok) return setError(r.error)
    setAlso([...also.filter((a) => a.id !== b.id), ...(keepOld ? [{ ...home, access: 'full' as const }] : [])].sort((x, y) => x.code.localeCompare(y.code)))
    notify(keepOld ? `${b.name} is now ${user.name}'s home branch` : `${user.name} left ${home.name}; ${b.name} is now their home branch`)
    setHome(b); onChanged()
  })
  return (
    <Modal title={`Branches — ${user.name}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>They keep one login and the same roles in every branch here, and pick the branch they are working in at the top left after signing in.</p>
      <div className="review-card" style={{ display: 'block' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
          <span><strong>{home.code} — {home.name}</strong> <span className="status-badge status-blue"><span className="status-dot" />Home branch</span></span>
          <button type="button" className="filter-button" disabled={pending || !also.length} onClick={() => makeHome(also[0], false)}
            title={also.length ? `Remove this branch: ${also[0].name} becomes the home branch` : 'Add another branch first: every branch login needs a home branch'} aria-label={`Remove ${home.name}`}><X size={13} /> Remove</button>
        </div>
        {also.map((b) => (
          <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0', borderTop: '1px solid #eef1f5' }}>
            <span>{b.code} — {b.name}{notActive(b.id) && <small className="text-amber" style={{ display: 'block' }}>Not active yet: {user.name} can switch to it once it is activated (Branches)</small>}</span>
            <span className="row-actions" style={{ display: 'flex', gap: 6 }}>
              <select aria-label={`What ${user.name} sees in ${b.name}`} title="Own work: only the leads, calls, students, batches and tickets that are theirs. Full: everything their role allows there." value={b.access ?? 'own'} disabled={pending} onChange={(e) => setAccess(b, e.target.value as 'own' | 'full')}><option value="own">Own work only</option><option value="full">Full access</option></select>
              <button type="button" className="filter-button" disabled={pending} onClick={() => makeHome(b, true)} title={`Make ${b.name} the home branch (${home.name} stays as an extra branch)`}>Make home</button>
              <button type="button" className="filter-button" disabled={pending} onClick={() => remove(b)} aria-label={`Remove ${b.name}`}><X size={13} /> Remove</button>
            </span>
          </div>
        ))}
        {!also.length && <p className="section-hint" style={{ margin: '6px 0 0' }}>Works only in the home branch. To move or remove it, add the new branch first, then “Make home”.</p>}
      </div>
      {free.length > 0 && (
        <div className="set-inline" style={{ marginTop: 12, display: 'flex', gap: 8 }}>
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Branch to add" style={{ flex: 1 }}>
            <option value="">Also works in…</option>
            {free.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}{notActive(b.id) ? ' (not active yet)' : ''}</option>)}
          </select>
          <button type="button" className="button primary" disabled={pending || !pick} onClick={add}><Plus size={14} /> Add branch</button>
        </div>
      )}
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Done</button></div>
    </Modal>
  )
}
