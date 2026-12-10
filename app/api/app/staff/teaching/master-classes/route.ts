import { saveMasterClassAction } from '@/app/master-class-actions'
import { withTenant } from '@/lib/db/withTenant'
import { listMasterClasses, masterClassOptions, type McInput } from '@/modules/masterclasses/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Master Classes (as app/(panel)/master-classes): the classes (coming first), what the student filter offers
// (courses, trainers, and for head office the branches) and what this person may do.
export const GET = staffRoute('Master Classes', async ({ ctx: { actor, ok, isSuper, branches } }) => {
  const d = await withTenant(actor, async (tx) => ({ rows: await listMasterClasses(tx, actor), options: await masterClassOptions(tx, actor) }))
  return plain({
    ...d, isSuper, branches,
    can: { create: ok('create', 'masterclass'), update: ok('update', 'masterclass'), remove: ok('delete', 'masterclass'), whatsapp: ok('whatsapp', 'masterclass') },
  })
})

// A new master class: { title, instructor, about?, date, time, durationMin, mode, venue?, link?, seats?, branchIds,
// courseIds, trainerIds, statuses } (saveMasterClassAction). Returns its id.
export const POST = staffRoute('Master Classes', async ({ req }) => unwrap(await saveMasterClassAction(null, (await body(req)) as McInput)) ?? null)
