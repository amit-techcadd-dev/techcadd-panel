import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/modules/fees/plan'
import { calendar } from '@/modules/reports/calendar'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { param } from '../shared'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const addDays = (k: string, n: number) => new Date(Date.parse(`${k}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const monday = (k: string) => addDays(k, -((new Date(`${k}T00:00:00Z`).getUTCDay() + 6) % 7))

// Staff app → Calendar (app/(panel)/calendar), as a day's agenda: the panel's own service in its week view, with the
// week of the day on screen (counts per day) and that one day listed in full (the page's "week, one picked day").
// ?day=YYYY-MM-DD (today by default).
export const GET = staffRoute('Calendar', async ({ ctx, url }) => {
  const { actor } = ctx
  const today = todayIST()
  const d = param(url, 'day')
  const day = ISO.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) ? d : today
  const start = monday(day), end = addDays(start, 6)
  const data = await withTenant(actor, (tx) => calendar(tx, actor, { view: 'week', month: start.slice(0, 7), gridFrom: start, gridTo: end, from: day, to: day, today, branchId: actor.branchId }))
  return plain({ ...data, day })
})
