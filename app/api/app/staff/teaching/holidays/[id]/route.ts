import { removeClassHolidayAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage } from '../../_lib'

export const dynamic = 'force-dynamic'

// "Not a holiday": the day becomes a class day again (removeClassHolidayAction, with the Holidays tick).
export const DELETE = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  needPage(ctx, CLASS_PAGES)
  unwrap(await removeClassHolidayAction(params.id))
})
