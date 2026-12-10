import { sendBroadcastAction } from '@/app/actions'
import type { AudienceInput } from '@/modules/notifications/broadcasts'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Staff app → Bulk WhatsApp → send: { campaignId, audience, texts }, as for the preview. sendBroadcastAction (the
// panel's own "Send"): needs Bulk WhatsApp → Send and WhatsApp switched on; one message per mobile number goes into the
// outbox and out within minutes. Returns { queued }.
export const POST = staffRoute('Bulk WhatsApp', async ({ req }) => {
  const b = await body(req)
  const texts = Array.isArray(b.texts) ? b.texts.map((t) => String(t ?? '')) : []
  return unwrap(await sendBroadcastAction(String(b.campaignId ?? ''), b.audience as AudienceInput, texts)) ?? null
})
