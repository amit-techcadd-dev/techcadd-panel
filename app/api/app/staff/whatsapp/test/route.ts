import { testWaCampaignAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Bulk WhatsApp → send a test to one's own number with sample details: { campaignId, to, texts }
// (testWaCampaignAction, the panel's "Send a test"). Returns which provider it went through.
export const POST = staffRoute('Bulk WhatsApp', async ({ req }) => {
  const b = await body(req)
  const texts = Array.isArray(b.texts) ? b.texts.map((t) => String(t ?? '')) : []
  return unwrap(await testWaCampaignAction(String(b.campaignId ?? ''), String(b.to ?? ''), texts)) ?? null
})
