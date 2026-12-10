import { withTenant } from '@/lib/db/withTenant'
import { callForRegistration, enquiryForRegistration, registrationForUpgrade, searchRegistrationSources, searchRegistrationsToUpgrade, type SourceFilter } from '@/modules/registrations/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const FILTERS: SourceFilter[] = ['all', 'call', 'lead', 'visited']

// Staff app → New registration → find the student, as the panel form does (same services, same ticks):
// ?q=&filter=all|call|lead|visited  → the random calls, leads and visited enquiries a registration can start from;
// ?q=&upgrade=1                       → older registrations an upgrade continues from;
// ?kind=enquiry|call|registration&id= → that one's details, to fill the form with.
export const GET = staffRoute('Registration', async ({ ctx: { actor, ok }, url }) => {
  if (!ok('create', 'registration')) throw new AppError(403, 'Registering students needs “Admit / register” (Registration).', 'forbidden')
  const sp = url.searchParams
  const kind = sp.get('kind') ?? '', id = sp.get('id') ?? ''
  if (kind) {
    const d = await withTenant(actor, (tx): Promise<object | null> => kind === 'call' ? (ok('read', 'call') ? callForRegistration(tx, actor, id) : Promise.resolve(null))
      : kind === 'registration' ? registrationForUpgrade(tx, actor, id) : enquiryForRegistration(tx, actor, id))
    if (!d) throw new AppError(404, kind === 'call' ? 'This call is not available' : kind === 'registration' ? 'This registration is not available' : 'This enquiry is not available', 'not_found')
    return plain({ kind, data: d })
  }
  const q = (sp.get('q') ?? '').trim().slice(0, 100)
  if (sp.get('upgrade') === '1') return plain(await withTenant(actor, (tx) => searchRegistrationsToUpgrade(tx, actor, q)))
  const f = sp.get('filter') as SourceFilter
  return plain(await withTenant(actor, (tx) => searchRegistrationSources(tx, actor, q, FILTERS.includes(f) ? f : 'all')))
})
