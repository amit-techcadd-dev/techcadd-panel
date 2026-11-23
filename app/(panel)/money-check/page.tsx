export const dynamic = 'force-dynamic'
import { MoneyCheckPanel } from '@/components/money-check'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { moneyCheck } from '@/modules/ops/money-check'

// Administration / Money Check (head office): every mismatch the nightly reconciliation finds, and where it is.
export default async function Page() {
  const { actor } = await requirePage('Money Check')
  const data = await withTenant(actor, (tx) => moneyCheck(tx, actor))
  return <MoneyCheckPanel data={data} />
}
