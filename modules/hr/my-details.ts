// My account → Profile → Employee details: the person's own HR profile (employee ID, card, job, shift, leaves,
// how they mark attendance, personal details). Only their own row; read on the server's own connection by user id.
import { sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db/withTenant'

export type MyEmployeeDetails = {
  empCode: string; cardUid: string | null; branch: string | null; designation: string | null; department: string | null
  joiningDate: string | null; probationEnd: string | null; confirmedOn: string | null; exitDate: string | null
  shiftStart: string; shiftEnd: string; breakStart: string | null; breakEnd: string | null; paidLeavesYear: number | null; monthlyPaidLeaves: number | null; shortLeaveHours: number | null
  attendanceMode: 'card' | 'face' | 'both'; headOffice: boolean; isManager: boolean; isActive: boolean; faceSaved: boolean
  dateOfBirth: string | null; gender: string | null; bloodGroup: string | null; address: string | null; emergencyName: string | null; emergencyPhone: string | null
}

export async function myEmployeeDetails(sys: Tx, userId: string): Promise<MyEmployeeDetails | null> {
  const [r] = (await sys.execute<Record<string, unknown>>(sql`
    select e.emp_code, e.card_uid, b.name as branch, e.designation, e.department, e.joining_date::text as joining_date, e.probation_end::text as probation_end,
      e.confirmed_on::text as confirmed_on, e.exit_date::text as exit_date, e.shift_start, e.shift_end, e.break_start, e.break_end, e.paid_leaves_year::float as paid_leaves_year,
      e.monthly_paid_leaves::float as monthly_paid_leaves, e.short_leave_hours::float as short_leave_hours, e.attendance_mode, e.head_office, e.is_manager, e.is_active,
      exists(select 1 from hr_face_profiles f where f.user_id = e.user_id) as face_saved,
      p.date_of_birth::text as date_of_birth, p.gender, p.blood_group, p.address, p.emergency_name, p.emergency_phone
    from hr_employees e left join branches b on b.id = e.branch_id left join hr_employee_personal p on p.user_id = e.user_id
    where e.user_id = ${userId}`)).rows
  if (!r) return null
  const s = (v: unknown) => (v == null || v === '' ? null : String(v))
  const n = (v: unknown) => (v == null ? null : Number(v))
  return {
    empCode: String(r.emp_code), cardUid: s(r.card_uid), branch: s(r.branch), designation: s(r.designation), department: s(r.department),
    joiningDate: s(r.joining_date), probationEnd: s(r.probation_end), confirmedOn: s(r.confirmed_on), exitDate: s(r.exit_date),
    shiftStart: String(r.shift_start ?? '09:00'), shiftEnd: String(r.shift_end ?? '18:00'), breakStart: s(r.break_start), breakEnd: s(r.break_end), paidLeavesYear: n(r.paid_leaves_year), monthlyPaidLeaves: n(r.monthly_paid_leaves), shortLeaveHours: n(r.short_leave_hours),
    attendanceMode: (r.attendance_mode as MyEmployeeDetails['attendanceMode']) ?? 'both', headOffice: !!r.head_office, isManager: !!r.is_manager, isActive: !!r.is_active, faceSaved: !!r.face_saved,
    dateOfBirth: s(r.date_of_birth), gender: s(r.gender), bloodGroup: s(r.blood_group), address: s(r.address), emergencyName: s(r.emergency_name), emergencyPhone: s(r.emergency_phone),
  }
}
