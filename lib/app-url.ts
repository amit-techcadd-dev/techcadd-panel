import 'server-only'
import { headers } from 'next/headers'
import QRCode from 'qrcode'

/** Public origin of this app, e.g. https://erp.techcadd.in. Prefers APP_URL; falls back to the request host. */
export async function appOrigin(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '')
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

/** Inline SVG markup of a QR code for the given URL. */
export const qrSvg = (url: string, dark = '#111827') =>
  QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark, light: '#0000' } })
