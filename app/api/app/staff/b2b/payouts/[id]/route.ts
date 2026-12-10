import { payoutProof } from '@/modules/b2b/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a payout's proof (as app/b2b-files/payout/[id]: for the staff with the B2B tick), sent as the file itself.
export const GET = staffRoute<{ id: string }>('B2B Partners', async ({ ctx: { actor }, params }) => {
  const f = await payoutProof({ actor, partnerId: null }, params.id).catch(() => null)
  if (!f) throw new AppError(404, 'The proof was not found', 'not_found')
  return fileResponse({ data: f.data, mime: f.mime, fileName: f.name })
})
