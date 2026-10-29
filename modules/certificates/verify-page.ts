// What a scanned certificate QR code (its /verify/<hash> page) shows; head office picks it on the certificate desk:
//   simple  a confirmation only: issued by techcadd to the student (father, registration no., course details), with no
//           view / download of the certificate (the default)
//   full    the same, plus "View certificate" and "Download PDF" (and the project certificate)
// Staff print from /verify/<hash>/certificate either way.
import { and, eq, isNull } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { settings } from '@/lib/db/schema'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { isHeadOffice } from './override'

export type VerifyPageMode = 'simple' | 'full'
const KEY = 'certificate.verify_page'

export async function verifyPageModeIn(tx: Tx): Promise<VerifyPageMode> {
  const [s] = await tx.select({ value: settings.value }).from(settings).where(and(isNull(settings.branchId), eq(settings.key, KEY)))
  return s?.value === 'full' ? 'full' : 'simple'
}
export const verifyPageMode = () => withSystem(verifyPageModeIn)

export async function setVerifyPageMode(tx: Tx, actor: Actor, mode: VerifyPageMode) {
  if (!isHeadOffice(actor)) throw new Error('Only head office chooses what a scanned certificate shows')
  if (mode !== 'simple' && mode !== 'full') throw new Error('Unknown page')
  const before = await verifyPageModeIn(tx)
  const [cur] = await tx.select({ id: settings.id }).from(settings).where(and(isNull(settings.branchId), eq(settings.key, KEY)))
  if (cur) await tx.update(settings).set({ value: mode }).where(eq(settings.id, cur.id))
  else await tx.insert(settings).values({ key: KEY, value: mode })
  await audit(tx, actor, { action: 'update', entity: 'setting', entityId: KEY, before, after: mode })
}
