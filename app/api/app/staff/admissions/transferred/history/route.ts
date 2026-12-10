import { leadHistoryAction } from '@/app/actions'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { UUID } from '../../shared'

export const dynamic = 'force-dynamic'

// Staff app: one transferred lead's whole story (the panel's History): ?kind=call|enquiry&id= . The panel's own action.
export const GET = staffRoute('Transferred Leads', async ({ url }) => {
  const kind = url.searchParams.get('kind')
  const id = url.searchParams.get('id') ?? ''
  if ((kind !== 'call' && kind !== 'enquiry') || !UUID.test(id)) throw new AppError(404, 'Lead not found', 'not_found')
  return unwrap(await leadHistoryAction({ kind, id }))
})
