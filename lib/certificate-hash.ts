import { createHmac, timingSafeEqual } from 'crypto'
import { serverSecret } from './auth/secret'

const key = () => serverSecret('CERT_SECRET')

/** HMAC over the certificate's identity. Forging a valid URL requires the server secret. */
export const certHash = (certNo: string, registrationId: string, issuedAt: Date) =>
  createHmac('sha256', key()).update(`${certNo}|${registrationId}|${issuedAt.toISOString()}`).digest('hex')

/** Head office's adoption of a certificate whose link this server did not make: signs the row as it stands, link included. */
export const certSig = (certNo: string, registrationId: string, issuedAt: Date, hash: string) =>
  createHmac('sha256', key()).update(`adopt|${certNo}|${registrationId}|${issuedAt.toISOString()}|${hash}`).digest('hex')

/** The certificate row is genuine: its link was made by this server, or head office adopted it as it stands. */
export const certificateSigned = (c: { certNo: string; registrationId: string; issuedAt: Date; verificationHash: string; verificationSig: string | null }) =>
  hashMatches(certHash(c.certNo, c.registrationId, c.issuedAt), c.verificationHash)
  || (!!c.verificationSig && hashMatches(certSig(c.certNo, c.registrationId, c.issuedAt, c.verificationHash), c.verificationSig))

export function hashMatches(expected: string, actual: string): boolean {
  const a = Buffer.from(expected), b = Buffer.from(actual)
  return a.length === b.length && timingSafeEqual(a, b)
}
