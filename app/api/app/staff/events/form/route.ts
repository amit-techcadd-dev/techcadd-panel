import { withTenant } from '@/lib/db/withTenant'
import { collegeOptions } from '@/modules/college-leads/options'
import { getEvent, listDesigns } from '@/modules/events/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f-]{36}$/i

// Staff app → New / Edit event (app/(panel)/events/new and events/[id]/edit): what the form is filled from: the event
// itself (?id=, to change it; its quiz cannot change once people have answered), the certificate designs to pick from
// (by name: their pictures are drawn in the panel) and the colleges an event can be for.
export const GET = staffRoute('Seminars & Workshops', async ({ ctx: { actor, ok }, url }) => {
  const id = url.searchParams.get('id') ?? ''
  if (id && !UUID.test(id)) throw new AppError(404, 'Event not found', 'not_found')
  if (id ? !ok('update', 'event') : !ok('create', 'event')) throw new AppError(403, id ? 'Your role cannot change events.' : 'Your role cannot make events.', 'forbidden')
  const d = await withTenant(actor, async (tx) => ({ ev: id ? await getEvent(tx, actor, id) : null, designs: await listDesigns(tx, actor) }))
  if (id && !d.ev) throw new AppError(404, 'Event not found', 'not_found')
  return plain({
    event: d.ev?.event ?? null,
    designs: d.designs.map((x) => ({ id: x.id, name: x.name, branch: x.branch })),
    colleges: await collegeOptions(actor),
    canDesign: ok('read', 'certdesign'),
  })
})
