// Head office adopts certificates whose verification link this server did not make: rows brought straight into the
// database (an import of old certificates, a number changed by hand) carry a link that fails the check, so their
// verify page says "Not found" and the certificate page 404s. Adopting signs each such row as it stands (number,
// student, date and its link) into verification_sig: the link the student already has starts working, and any
// later change to the row fails the check again. Certificates made here are left as they are.
import { sql } from 'drizzle-orm'
import { certificates } from '@/lib/db/schema'
import { audit } from '@/lib/audit'
import { certSig, certificateSigned } from '@/lib/certificate-hash'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { isHeadOffice } from './override'

export async function adoptUnsignedCertificates(tx: Tx, actor: Actor, opts: { dryRun?: boolean } = {}) {
  if (!isHeadOffice(actor)) throw new Error('Only head office adopts certificates')
  // read exactly as the verify page reads them (the issue time parsed the same way), or the signatures would not match
  const rows = await tx.select({ id: certificates.id, certNo: certificates.certNo, registrationId: certificates.registrationId, issuedAt: certificates.issuedAt, verificationHash: certificates.verificationHash, verificationSig: certificates.verificationSig }).from(certificates)
  const readable = rows.filter((r) => r.issuedAt instanceof Date && !Number.isNaN(r.issuedAt.getTime()))
  const unsigned = readable.filter((r) => !certificateSigned(r))
  if (!opts.dryRun) {
    for (let i = 0; i < unsigned.length; i += 500) {
      const part = unsigned.slice(i, i + 500)
      const values = sql.join(part.map((r) => sql`(${r.id}::uuid, ${certSig(r.certNo, r.registrationId, r.issuedAt, r.verificationHash)})`), sql`, `)
      await tx.execute(sql`update certificates c set verification_sig = v.sig from (values ${values}) as v(id, sig) where c.id = v.id`)
    }
    if (unsigned.length) await audit(tx, actor, { action: 'adopt_certificates', entity: 'certificate', entityId: 'all', after: { adopted: unsigned.length, examples: unsigned.slice(0, 5).map((r) => r.certNo) } })
  }
  // which ones (head office only): to look into them, e.g. a date that cannot be read cannot be adopted and its link stays "Not found"
  const unreadable = rows.filter((r) => !readable.includes(r))
  const issuedRaw = unreadable.length
    ? (await tx.execute<{ cert_no: string; issued_at: string | null }>(sql`select cert_no, issued_at::text from certificates where id in (${sql.join(unreadable.map((r) => sql`${r.id}::uuid`), sql`, `)})`)).rows
    : []
  return {
    total: rows.length, adopted: opts.dryRun ? 0 : unsigned.length, unsigned: unsigned.length, unreadableDate: unreadable.length,
    unsignedCertNos: unsigned.slice(0, 50).map((r) => r.certNo),
    unreadable: issuedRaw.slice(0, 50).map((r) => ({ certNo: r.cert_no, issuedAt: r.issued_at })),
  }
}
