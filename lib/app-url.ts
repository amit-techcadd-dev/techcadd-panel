import 'server-only'
import { headers } from 'next/headers'
import QRCode from 'qrcode'

/**
 * Public origin of this app, e.g. https://admission.techcadd.com: APP_URL. Only outside production does it fall back to the
 * request's host, which the caller controls: a live server building a password-reset link from it would mail a link
 * to whatever site the attacker named. So in production APP_URL is required.
 */
export async function appOrigin(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '')
  if (process.env.NODE_ENV === 'production') throw new Error('APP_URL is not set: add the address of the panel (https://admission.techcadd.com) to the server settings')
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

/** Inline SVG markup of a QR code for the given URL. */
export const qrSvg = (url: string, dark = '#111827') =>
  QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark, light: '#0000' } })
