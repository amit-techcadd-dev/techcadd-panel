'use client'
// My account → Profile → Employee details: the person's own HR profile, for every kind of employee (staff, trainer,
// counsellor, HR...). Read-only: HR changes it (Employees); personal details are edited in My HR.
import { Fragment } from 'react'
import Link from 'next/link'
import { BadgeCheck, IdCard } from 'lucide-react'
import type { MyEmployeeDetails } from '@/modules/hr/my-details'

const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—')
const ampm = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }
const MODE = { card: 'Card only', face: 'Face only (tablet or own panel)', both: 'Card or face (tablet or own panel)' }
const GENDER: Record<string, string> = { female: 'Female', male: 'Male', other: 'Other' }

export function EmployeeDetails({ e }: { e: MyEmployeeDetails | null }) {
  if (!e) return (
    <div className="panel" style={{ marginTop: 16 }}>
      <div className="panel-header"><div><h2><IdCard size={18} style={{ verticalAlign: -3 }} /> Employee details</h2><span>No HR profile yet: ask HR to add you as an employee.</span></div></div>
    </div>
  )
  const rows: [string, React.ReactNode][] = [
    ['Employee ID', <strong key="c" style={{ fontSize: 15 }}>{e.empCode}</strong>],
    ['Status', e.isActive ? (e.exitDate ? `Working · leaving ${day(e.exitDate)}` : 'Working') : 'Switched off'],
    ['Branch', e.headOffice ? `${e.branch ?? '—'} · under head office` : e.branch ?? '—'],
    ['Designation', e.designation ?? '—'],
    ['Department', e.department ?? '—'],
    ['Manager', e.isManager ? 'Yes (gives tasks to the branch)' : 'No'],
    ['Joined', day(e.joiningDate)],
    ['Probation ends', day(e.probationEnd)],
    ['Confirmed on', day(e.confirmedOn)],
    ['Shift', e.breakStart && e.breakEnd ? `${ampm(e.shiftStart)} – ${ampm(e.breakStart)}, ${ampm(e.breakEnd)} – ${ampm(e.shiftEnd)} (free ${ampm(e.breakStart)} – ${ampm(e.breakEnd)})` : `${ampm(e.shiftStart)} – ${ampm(e.shiftEnd)}`],
    ['Paid leaves', e.monthlyPaidLeaves != null ? `${e.monthlyPaidLeaves} a month` : e.paidLeavesYear != null ? `${e.paidLeavesYear} a year` : 'The branch’s rule'],
    ['Short leave', e.shortLeaveHours != null ? `${e.shortLeaveHours} hours a month` : 'The branch’s rule'],
    ['Attendance by', MODE[e.attendanceMode] ?? e.attendanceMode],
    ['Card', e.cardUid ?? 'No card yet'],
    ['Face', e.faceSaved ? <span key="f" className="text-green"><BadgeCheck size={14} style={{ verticalAlign: -2 }} /> Saved (mark attendance from your panel)</span> : 'Not saved yet: HR saves it once on the branch tablet'],
  ]
  const personal: [string, React.ReactNode][] = [
    ['Date of birth', day(e.dateOfBirth)], ['Gender', e.gender ? GENDER[e.gender] ?? e.gender : '—'], ['Blood group', e.bloodGroup ?? '—'],
    ['Address', e.address ?? '—'], ['Emergency contact', e.emergencyName ? `${e.emergencyName}${e.emergencyPhone ? ` · ${e.emergencyPhone}` : ''}` : '—'],
  ]
  const dl = (list: [string, React.ReactNode][]) => (
    <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, auto) 1fr', gap: '6px 16px', margin: 0, fontSize: 13.5 }}>
      {list.map(([k, v]) => <Fragment key={k}><dt style={{ color: '#64748b' }}>{k}</dt><dd style={{ margin: 0 }}>{v}</dd></Fragment>)}
    </dl>
  )
  return (
    <div className="panel" style={{ marginTop: 16 }}>
      <div className="panel-header">
        <div><h2><IdCard size={18} style={{ verticalAlign: -3 }} /> Employee details</h2><span>Your HR profile. HR changes these; your personal details are edited in My HR.</span></div>
        <Link className="text-button" href="/my-hr">My HR</Link>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
        {dl(rows)}
        <div style={{ display: 'grid', gap: 8, alignContent: 'start' }}><strong style={{ fontSize: 13 }}>Personal</strong>{dl(personal)}</div>
      </div>
    </div>
  )
}
