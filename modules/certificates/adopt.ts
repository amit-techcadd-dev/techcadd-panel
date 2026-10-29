// Head office adopts certificates whose verification link this server did not make: rows brought straight into the
// database (an import of old certificates, a number changed by hand) carry a link that fails the check, so their
// verify page says "Not found" and the certificate page 404s. Adopting signs each such row as it stands (number,
// student, date and its link) into verification_sig: the link the student already has starts working, and any
// later change to the row fails the check again. Certificates made here are left as they are.
import { sql } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { certSig, certificateSigned } from '@/lib/certificate-hash'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { isHeadOffice } from './override'

export async function adoptUnsignedCertificates(tx: Tx, actor: Actor, opts: { dryRun?: boolean } = {}) {
  if (!isHeadOffice(actor)) throw new Error('Only head office adopts certificates')
  const rows = (await tx.execute<{ id: string; cert_no: string; registration_id: string; issued_at: Date; verification_hash: string; verification_sig: string | null }>(sql`
    select id, cert_no, registration_id, issued_at, verification_hash, verification_sig from certificates`)).rows
  const unsigned = rows.filter((r) => !certificateSigned({ certNo: r.cert_no, registrationId: r.registration_id, issuedAt: new Date(r.issued_at), verificationHash: r.verification_hash, verificationSig: r.verification_sig }))
  if (!opts.dryRun) {
    for (let i = 0; i < unsigned.length; i += 500) {
      const part = unsigned.slice(i, i + 500)
      const values = sql.join(part.map((r) => sql`(${r.id}::uuid, ${certSig(r.cert_no, r.registration_id, new Date(r.issued_at), r.verification_hash)})`), sql`, `)
      await tx.execute(sql`update certificates c set verification_sig = v.sig from (values ${values}) as v(id, sig) where c.id = v.id`)
    }
    if (unsigned.length) await audit(tx, actor, { action: 'adopt_certificates', entity: 'certificate', entityId: 'all', after: { adopted: unsigned.length, examples: unsigned.slice(0, 5).map((r) => r.cert_no) } })
  }
  return { total: rows.length, adopted: opts.dryRun ? 0 : unsigned.length, unsigned: unsigned.length }
}
