// Certificates given in the OLD techcadd system (before this panel). Their QR codes / links open
//   https://www.techcadd.com/certificate.php?reg=TCD/4009/472&code=4009
// (reg = the student's old registration number, code = the old centre code: the middle part of that number). The website
// sends that address on to /verify/legacy here. The old students were brought over with their exact old number
// (legacy_reg_no, and by modules/import/oldsystem.ts their whole old row, legacy_data), but no certificate row: every old
// student is shown as given a certificate by techcadd (the old QR is only on certificates the old system printed). A
// student who has since been given a certificate in this panel is sent to its /verify/<hash> page. Students registered in
// this panel (no legacy number) are never shown here: their certificates are the panel's own.
import { sql } from 'drizzle-orm'
import { withSystem, type Tx } from '@/lib/db/withTenant'

export type LegacyCertificate = {
  regNo: string; name: string; branch: string
  /** given a certificate in this panel since: its verification page */
  href: string | null
}

export type LegacyLookup =
  | { found: false }
  | { found: true; redirect: string }
  | { found: true; redirect: null; certificates: LegacyCertificate[] }

/** The number as printed: no spaces, upper case (tcd/4009/472 and "TCD / 4009 / 472" are TCD/4009/472). */
export const cleanLegacyReg = (raw: string) => raw.replace(/\s+/g, '').toUpperCase().slice(0, 40)

/** The verification address of an old certificate (what the old QR code now leads to). */
export const legacyHref = (reg: string) => `/verify/legacy?reg=${encodeURIComponent(reg)}`

/**
 * The old certificate(s) behind an old registration number. `code`, when given, must be that number's centre code, as the
 * old link always carried it. Found for every student brought over from the old system; a number that does not exist, or
 * belongs to a student registered in this panel without a certificate here, is "not found".
 * The old system allowed one number twice; the importer kept the second as TCD/…/472-2, so both are looked at and
 * every one with a certificate is shown.
 */
export const findLegacyCertificate = (rawReg: string, rawCode?: string | null): Promise<LegacyLookup> =>
  withSystem((tx) => findLegacyCertificateIn(tx, rawReg, rawCode))

export async function findLegacyCertificateIn(tx: Tx, rawReg: string, rawCode?: string | null): Promise<LegacyLookup> {
  const reg = cleanLegacyReg(rawReg ?? '').replace(/-\d+$/, '')
  if (!/^[A-Z0-9]+(\/[A-Z0-9]+)+$/.test(reg)) return { found: false }
  const code = String(rawCode ?? '').trim()
  // a field of the old row; phpMyAdmin wrote an empty value as NULL
  const old = (k: string) => sql`nullif(nullif(trim(r.legacy_data->>${k}), ''), 'NULL')`
  const dup = `^${reg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-[0-9]+$`

  const rows = (await tx.execute<{
    id: string; reg_no: string; imported: boolean; hash: string | null; first: string; last: string | null; branch: string; centre: string | null
  }>(sql`
    select r.id, r.reg_no, (r.legacy_data is not null or r.legacy_reg_no is not null) as imported,
      (select ce.verification_hash from certificates ce where ce.registration_id = r.id order by ce.is_revoked, ce.issued_at desc limit 1) as hash,
      p.first_name as first, p.last_name as last, b.name as branch, ${old('center_code')} as centre
    from registrations r
      join persons p on p.id = r.person_id
      join branches b on b.id = r.branch_id
    where r.deleted_at is null
      and (upper(replace(coalesce(r.legacy_reg_no, r.reg_no), ' ', '')) = ${reg} or upper(replace(coalesce(r.legacy_reg_no, r.reg_no), ' ', '')) ~ ${dup})
    order by r.reg_no
    limit 10`)).rows
  if (!rows.length) return { found: false }
  // the link's code is the old centre code (the middle of TCD/<code>/<n>): a number with another centre's code is not genuine
  const mine = rows.filter((r) => !code || (r.centre ?? reg.split('/')[1]) === code)
  if (!mine.length) return { found: false }

  // given a certificate in the new panel since: that certificate is the record
  const issued = mine.filter((r) => r.hash)
  if (issued.length === 1 && mine.length === 1) return { found: true, redirect: `/verify/${issued[0].hash}` }

  // a certificate of the old system: every student brought over from it
  const given = mine.filter((r) => r.hash || r.imported)
  if (!given.length) return { found: false }
  if (given.length === 1 && given[0].hash) return { found: true, redirect: `/verify/${given[0].hash}` }
  return {
    found: true, redirect: null,
    certificates: given.map((r) => ({
      regNo: r.reg_no, name: `${r.first} ${r.last ?? ''}`.trim(), branch: r.branch,
      href: r.hash ? `/verify/${r.hash}` : null,
    })),
  }
}
