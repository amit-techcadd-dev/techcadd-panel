export const dynamic = 'force-dynamic'
import { TasksPanel } from '@/components/hr-tasks'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { getTaskChart, isManager, listTasks, receiversFor, taskReport, type TaskChart, type TaskView } from '@/modules/hr/tasks'

// Tasks: given to me, given by me, all of the branch ("See every task"), the report (charts of the tasks given in a
// period: all of the branch with "See every task", else mine) and the task chart ("Task chart").
// The tab, the open / done filter and the report's period (?from=&to=, the last 30 days unless picked) live in the address.
const ISO = /^\d{4}-\d{2}-\d{2}$/
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; show?: string; from?: string; to?: string }> }) {
  const { actor, ok } = await requirePage('Tasks')
  const sp = await searchParams
  const can = { all: ok('read', 'task'), chart: ok('plan', 'task'), anyone: ok('assign', 'task') }
  const tab = sp.tab === 'given' || sp.tab === 'report' || (sp.tab === 'all' && can.all) || (sp.tab === 'chart' && can.chart) ? sp.tab : 'mine'
  const show = sp.show === 'closed' || sp.show === 'all' ? sp.show : 'active'
  const today = todayIST()
  const d30 = new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10)
  const from = sp.from && ISO.test(sp.from) && sp.from <= today ? sp.from : d30
  const to = sp.to && ISO.test(sp.to) && sp.to >= from && sp.to <= today ? sp.to : today
  const d = await withTenant(actor, async (tx) => {
    let chart: TaskChart | null = null
    let chartError = ''
    if (tab === 'chart') {
      try { chart = await getTaskChart(tx, actor) } catch (e) { chartError = e instanceof Error ? e.message : 'The task chart could not be opened' }
    }
    return {
      receivers: await receiversFor(tx, actor),
      manager: await isManager(tx, actor),
      tasks: tab === 'chart' ? [] : tab === 'report' ? await taskReport(tx, actor, from, to) : await listTasks(tx, actor, tab as TaskView, { status: show }),
      chart, chartError,
    }
  })
  return <TasksPanel tab={tab} show={show} me={actor.userId} today={today} from={from} to={to} tasks={d.tasks} receivers={d.receivers} chart={d.chart} chartError={d.chartError} can={can} manager={d.manager} />
}
