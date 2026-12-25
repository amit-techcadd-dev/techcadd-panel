import { certificateDurationChoicesAction } from '@/app/actions'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Issue certificate: ?registrationId= → { joined, choices: [{ key, label, endsOn, note }] }, the lengths
// this student's certificate can print (the course's, and the one at their class hours when those differ). With two
// choices the app asks which one before issuing, as the panel does.
export const GET = staffRoute(null, async ({ ctx: { modules }, url }) => {
  if (!modules.includes('Issue Certificate') && !modules.includes('Certificate Requests')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  return plain(unwrap(await certificateDurationChoicesAction(url.searchParams.get('registrationId') ?? '')))
})
