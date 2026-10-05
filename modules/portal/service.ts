// What a logged-in student sees. No filtering code here on purpose: the database (student RLS policies)
// only returns this student's rows, so a bug in this file cannot leak anyone else's data.
import type { Actor, Tx } from '@/lib/db/withTenant'
import { certificateOverview, type CertOverviewRow } from '../certificates/service'
import { listFees, listReceipts, type FeeRow } from '../fees/service'

export type PortalItem = {
  fee: FeeRow
  cert: CertOverviewRow | null
  receipts: { receiptNo: string; amount: number; paidAt: string; mode: string; paperSlip: boolean }[]
}

export async function myPortal(tx: Tx, actor: Actor): Promise<PortalItem[]> {
  if (actor.role !== 'student') throw new Error('Forbidden: student portal')
  const fees = await listFees(tx, actor)
  const certs = await certificateOverview(tx, actor)
  const items: PortalItem[] = []
  for (const fee of fees) {
    const receipts = await listReceipts(tx, actor, fee.registrationId)
    items.push({
      fee,
      cert: certs.find((c) => c.registrationId === fee.registrationId) ?? null,
      receipts: receipts.map((r) => ({ receiptNo: r.receiptNo, amount: r.amount, paidAt: r.paidAt.toISOString(), mode: r.mode, paperSlip: !!r.slipId })),
    })
  }
  return items
}
