import { withTenant } from '@/lib/db/withTenant'
import { letterPdf } from '@/lib/letter-pdf'
import { fill } from '@/lib/letters/render'
import { LETTER_TITLE, SAMPLE, type LetterKind } from '@/lib/letters/standard'
import { companyArt, getTemplate, listCompanies } from '@/modules/letters/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const uuid = (v: string | null) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null)

// Staff app → Letter Templates → Preview: the saved wording as the letter prints, on the company's letterhead with
// the same sample details as the panel editor's preview (a PDF, marked draft). ?company=&kind=&id= as the list.
export const GET = staffRoute('Letter Templates', async ({ ctx: { actor }, url }) => {
  const sp = url.searchParams
  const kind: LetterKind = sp.get('kind') === 'internship_completion' ? 'internship_completion' : 'internship_offer'
  const d = await withTenant(actor, async (tx) => {
    const company = (await listCompanies(tx)).find((c) => c.id === uuid(sp.get('company')))
    if (!company) return null
    return { company, art: await companyArt(tx, company.id), t: await getTemplate(tx, kind, uuid(sp.get('id')), company.id) }
  })
  if (!d) throw new AppError(404, 'This company was not found.', 'not_found')
  const { company: c, art, t } = d
  const text = fill(t.body, { ...SAMPLE, company: c.legalName, company_name: c.name, contact_phone: c.contactPhone || SAMPLE.contact_phone, contact_email: c.contactEmail || SAMPLE.contact_email })
  const pdf = await letterPdf({
    text, refNo: SAMPLE.ref_no, date: SAMPLE.date, draft: true, letterhead: art.letterhead, sign: art.stamp,
    company: { name: art.name, legalName: art.legalName, contact: art.contact }, title: `${LETTER_TITLE[kind]} - ${t.name} (preview)`,
  })
  const file = `${LETTER_TITLE[kind]} ${c.name} ${t.name} preview`.replace(/[^\w .-]+/g, '-').replace(/\s+/g, '-').slice(0, 120)
  return fileResponse({ data: pdf, mime: 'application/pdf', fileName: `${file}.pdf` })
})
