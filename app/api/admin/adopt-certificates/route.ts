import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { adoptUnsignedCertificates } from '@/modules/certificates/adopt'
import { isHeadOffice } from '@/modules/certificates/override'

export const dynamic = 'force-dynamic'

// Head office: GET counts the certificates whose link does not verify; POST adopts them (modules/certificates/adopt.ts).
// Runs over every branch, whichever branch is being worked in.
async function run(dryRun: boolean) {
  const { actor } = await getActor()
  if (!isHeadOffice(actor)) return Response.json({ error: 'Head office only' }, { status: 403 })
  const all = { ...actor, branchId: null }
  try {
    const res = await withTenant(all, (tx) => adoptUnsignedCertificates(tx, all, { dryRun }))
    return Response.json(res, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    // head office only: the reason, to sort it out
    const err = e as { message?: string; cause?: { message?: string; code?: string } }
    return Response.json({ error: err.cause?.message ?? err.message ?? String(e), code: err.cause?.code ?? null }, { status: 500 })
  }
}
export const GET = () => run(true)
export const POST = () => run(false)
