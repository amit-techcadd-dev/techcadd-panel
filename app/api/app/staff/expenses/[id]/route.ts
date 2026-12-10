import { deleteExpenseAction } from '@/app/expense-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → delete an expense (Expenses → Delete), through the panel's own action: it goes to the Recycle Bin.
export const DELETE = staffRoute<{ id: string }>('Expenses', async ({ params }) => { unwrap(await deleteExpenseAction(params.id)) })
