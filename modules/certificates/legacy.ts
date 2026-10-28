// Certificates given in the OLD techcadd system (before this panel). Their QR codes / links open
//   https://www.techcadd.com/certificate.php?reg=TCD/4009/472&code=4009
// (reg = the student's old registration number, code = the old centre code: the middle part of that number). The website
// sends that address on to /verify/legacy here. The old students were brought over by modules/import/oldsystem.ts with
// their exact old number and their whole old row (legacy_data), but no certificate row: the old system's certificate is
// read from that record. A student who has since been given a certificate in this panel is sent to its /verify/<hash> page.
import { sql } from 'drizzle-orm'
import { withSystem, type Tx } from '@/lib/db/withTenant'

export type LegacyCertificate = {
  regNo: string; name: string; father: string | null; gender: string | null; course: string; department: string; branch: string
  centreCode: string | null; enrolled: string; joined: string | null; software: string | null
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
 * old link always carried it. Found only when the old system recorded the certificate as delivered (or the student is
 * marked completed): an old number without a certificate gives the same "not found" as one that does not exist.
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
    id: string; reg_no: string; status: string; imported: boolean; delivered: boolean; hash: string | null; first: string; last: string | null; father: string | null
    gender: string | null; course: string | null; dept: string; branch: string; centre: string | null; enrolled: string; joined: string | null; software: string | null
  }>(sql`
    select r.id, r.reg_no, r.status::text as status, r.legacy_data is not null as imported,
      coalesce(r.legacy_data->>'certi_delver', '') ~* 'deliver' as delivered,
      (select ce.verification_hash from certificates ce where ce.registration_id = r.id order by ce.is_revoked, ce.issued_at desc limit 1) as hash,
      p.first_name as first, p.last_name as last, p.father_name as father, p.gender::text as gender,
      coalesce(c.title, r.custom_course_title, ${old('course')}) as course, d.name as dept, b.name as branch,
      ${old('center_code')} as centre, r.enrollment_date::text as enrolled, r.joining_date::text as joined, ${old('software')} as software
    from registrations r
      join persons p on p.id = r.person_id
      join departments d on d.id = r.department_id
      join branches b on b.id = r.branch_id
      left join courses c on c.id = r.course_id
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

  // a certificate of the old system: recorded as delivered there, or brought over as completed
  const given = mine.filter((r) => r.hash || (r.imported && (r.delivered || r.status === 'completed')))
  if (!given.length) return { found: false }
  if (given.length === 1 && given[0].hash) return { found: true, redirect: `/verify/${given[0].hash}` }
  return {
    found: true, redirect: null,
    certificates: given.map((r) => ({
      regNo: r.reg_no, name: `${r.first} ${r.last ?? ''}`.trim(), father: r.father, gender: r.gender, course: r.course ?? r.dept, department: r.dept,
      branch: r.branch, centreCode: r.centre ?? reg.split('/')[1] ?? null, enrolled: r.enrolled, joined: r.joined, software: r.software,
      href: r.hash ? `/verify/${r.hash}` : null,
    })),
  }
}
