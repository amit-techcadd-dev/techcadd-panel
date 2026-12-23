import QRCode from 'qrcode'
import { appOrigin } from '@/lib/app-url'
import { getActor } from '@/lib/auth/current'
import { partnerOf, referLinks, refCodeFor } from '@/modules/b2b/service'

export const dynamic = 'force-dynamic'

// The QR code of a partner's link: ?type=lead|register, &format=png|svg, &download=1 to save it. A partner gets their
// own; B2B staff any partner's (&partner=<id>).
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams
  const { actor, session } = await getActor()
  const own = session.role === 'b2b_partner' ? (await partnerOf(session.userId))?.id ?? null : null
  const p = await refCodeFor({ actor, partnerId: own }, q.get('partner')).catch(() => null)
  if (!p) return new Response('Not found', { status: 404 })
  const type = q.get('type') === 'register' ? 'register' : 'lead'
  const url = referLinks(await appOrigin(), p.code)[type]
  const svg = q.get('format') === 'svg'
  const file = `${p.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'partner'}-${type === 'register' ? 'registration' : 'lead'}-qr.${svg ? 'svg' : 'png'}`
  const body = svg
    ? await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' })
    : new Uint8Array(await QRCode.toBuffer(url, { type: 'png', width: 800, margin: 2, errorCorrectionLevel: 'M' }))
  return new Response(body, {
    headers: {
      'Content-Type': svg ? 'image/svg+xml' : 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=300',
      ...(q.get('download') === '1' ? { 'Content-Disposition': `attachment; filename="${file}"` } : {}),
    },
  })
}
