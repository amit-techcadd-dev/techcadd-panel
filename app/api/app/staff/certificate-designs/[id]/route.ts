import { archiveDesignAction } from '@/app/event-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Designs → Remove (archiveDesignAction: only a design this person may change; events already
// using it keep printing it).
export const DELETE = staffRoute<{ id: string }>('Certificate Designs', async ({ params }) => unwrap(await archiveDesignAction(params.id)) ?? null)
