export const dynamic = 'force-dynamic'
import { IntegrationsPanel } from '@/components/integrations-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { integrations } from '@/modules/reports/integrations'

// Integrations: the outside services the panel works with (website leads, e-mail, WhatsApp, SMS, daily jobs),
// whether each is switched on, and what it did lately.
export default async function Page() {
  const { actor, isSuper } = await requirePage('Integrations')
  const data = await withTenant(actor, (tx) => integrations(tx, actor))
  return <IntegrationsPanel data={data} isSuper={isSuper} />
}
