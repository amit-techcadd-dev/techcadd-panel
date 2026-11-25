// The staff leaderboards in My HR: the branch's people ranked by tasks and by students, for a month. Read on the
// server's own connection (an employee cannot read colleagues' tasks or students), and only names and counts leave it:
// no task titles, no student names, no money.
//  - Tasks: tasks done in the month (and how many by their due day), the ones still open past their due day.
//  - Students: students who joined in the month (registrations by their enrolment day), credited to the counselor the
//    enquiry was with, else whoever registered the student.
import { sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db/withTenant'

export type TaskBoardRow = { userId: string; name: string; done: number; onTime: number; overdue: number }
export type StudentBoardRow = { userId: string; name: string; joined: number }
export type StaffBoards = { month: string; tasks: TaskBoardRow[]; students: StudentBoardRow[] }

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export async function staffLeaderboards(sys: Tx, branchId: string, month: string, today: string): Promise<StaffBoards> {
  if (!MONTH.test(month)) throw new Error('Pick a month')
  const [y, m] = month.split('-').map(Number)
  const from = `${month}-01`, to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  // the branch's working staff (an active login of the branch with an active HR profile)
  const staff = sql`select u.id, u.name from users u join hr_employees e on e.user_id = u.id
    where e.branch_id = ${branchId} and e.is_active and u.is_active and u.deleted_at is null`
  const tasks = (await sys.execute<{ id: string; name: string; done: number; on_time: number; overdue: number }>(sql`
    with s as (${staff})
    select s.id, s.name,
      count(t.id) filter (where t.status = 'done' and (t.done_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${to}::date)::int as done,
      count(t.id) filter (where t.status = 'done' and (t.done_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${to}::date
        and (t.due_on is null or (t.done_at at time zone 'Asia/Kolkata')::date <= t.due_on))::int as on_time,
      count(t.id) filter (where t.status in ('open', 'in_progress') and t.due_on < ${today}::date)::int as overdue
    from s left join tasks t on t.assigned_to = s.id and t.branch_id = ${branchId}
    group by s.id, s.name`)).rows
  const students = (await sys.execute<{ id: string; name: string; joined: number }>(sql`
    with s as (${staff}),
    j as (
      select coalesce(e.assigned_to, r.created_by) as uid from registrations r left join enquiries e on e.id = r.enquiry_id
      where r.branch_id = ${branchId} and r.deleted_at is null and r.enrollment_date between ${from}::date and ${to}::date
    )
    select s.id, s.name, count(j.uid)::int as joined from s left join j on j.uid = s.id group by s.id, s.name`)).rows
  return {
    month,
    tasks: tasks.filter((r) => r.done || r.overdue).map((r) => ({ userId: r.id, name: r.name, done: r.done, onTime: r.on_time, overdue: r.overdue }))
      .sort((a, b) => b.done - a.done || b.onTime - a.onTime || a.overdue - b.overdue || a.name.localeCompare(b.name)),
    students: students.filter((r) => r.joined).map((r) => ({ userId: r.id, name: r.name, joined: r.joined }))
      .sort((a, b) => b.joined - a.joined || a.name.localeCompare(b.name)),
  }
}
