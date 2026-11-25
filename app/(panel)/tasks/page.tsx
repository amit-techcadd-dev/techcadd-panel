export const dynamic = 'force-dynamic'
import { TasksPanel } from '@/components/hr-tasks'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { getTaskChart, isManager, listTasks, receiversFor, type TaskChart, type TaskView } from '@/modules/hr/tasks'

// Tasks: given to me, given by me, all of the branch ("See every task") and the task chart ("Task chart").
// The tab and the open / done filter live in the address.
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; show?: string }> }) {
  const { actor, ok } = await requirePage('Tasks')
  const sp = await searchParams
  const can = { all: ok('read', 'task'), chart: ok('plan', 'task'), anyone: ok('assign', 'task') }
  const tab = sp.tab === 'given' || (sp.tab === 'all' && can.all) || (sp.tab === 'chart' && can.chart) ? sp.tab : 'mine'
  const show = sp.show === 'closed' || sp.show === 'all' ? sp.show : 'active'
  const d = await withTenant(actor, async (tx) => {
    let chart: TaskChart | null = null
    let chartError = ''
    if (tab === 'chart') {
      try { chart = await getTaskChart(tx, actor) } catch (e) { chartError = e instanceof Error ? e.message : 'The task chart could not be opened' }
    }
    return {
      receivers: await receiversFor(tx, actor),
      manager: await isManager(tx, actor),
      tasks: tab === 'chart' ? [] : await listTasks(tx, actor, tab as TaskView, { status: show }),
      chart, chartError,
    }
  })
  return <TasksPanel tab={tab} show={show} me={actor.userId} today={todayIST()} tasks={d.tasks} receivers={d.receivers} chart={d.chart} chartError={d.chartError} can={can} manager={d.manager} />
}
