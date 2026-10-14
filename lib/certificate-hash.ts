import { createHmac, timingSafeEqual } from 'crypto'
import { serverSecret } from './auth/secret'

const key = () => serverSecret('CERT_SECRET')

/** HMAC over the certificate's identity. Forging a valid URL requires the server secret. */
export const certHash = (certNo: string, registrationId: string, issuedAt: Date) =>
  createHmac('sha256', key()).update(`${certNo}|${registrationId}|${issuedAt.toISOString()}`).digest('hex')

export function hashMatches(expected: string, actual: string): boolean {
  const a = Buffer.from(expected), b = Buffer.from(actual)
  return a.length === b.length && timingSafeEqual(a, b)
}
