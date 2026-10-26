import { chooseHelperAction } from '@/app/actions'
import { appRoute, body, unwrap } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// { trainerId }: the student picks one of the trainers who offered to help.
export const POST = appRoute<{ id: string }>(async ({ req, params }) => { unwrap(await chooseHelperAction(params.id, String((await body(req)).trainerId ?? ''))) })
