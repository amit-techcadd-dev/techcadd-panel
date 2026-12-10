import { previewBroadcastAction } from '@/app/actions'
import type { AudienceInput } from '@/modules/notifications/broadcasts'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Bulk WhatsApp → "Check who gets it": { campaignId, audience, texts } with audience as the panel sends it
// ({ kind: 'students', statuses, fee, … } or { kind: 'leads', types, categoryIds, interestedOnly, notRegistered, … }).
// previewBroadcastAction checks it (the same rules) and returns how many, in words, and the first few messages.
export const POST = staffRoute('Bulk WhatsApp', async ({ req }) => {
  const b = await body(req)
  const texts = Array.isArray(b.texts) ? b.texts.map((t) => String(t ?? '')) : []
  return unwrap(await previewBroadcastAction(String(b.campaignId ?? ''), b.audience as AudienceInput, texts)) ?? null
})
