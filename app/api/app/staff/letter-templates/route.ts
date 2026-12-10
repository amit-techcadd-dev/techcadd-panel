import { createLetterTemplateAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { LETTER_TITLE, VARIABLES, type LetterKind } from '@/lib/letters/standard'
import { getTemplate, listCompanies, listTemplates } from '@/modules/letters/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const uuid = (v: string | null) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null)

// Staff app → Letter Templates (as app/(panel)/letter-templates): the internship letters' wording per company. The
// companies, the two letters, that company's templates for the letter, and the one opened with its text (no id = the
// company's Standard), every {{variable}} it may use, and what this person may do (add, edit, delete; the companies
// themselves are head office's, in the panel). ?company=<id>&kind=internship_offer|internship_completion&id=<template>
export const GET = staffRoute('Letter Templates', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const sp = url.searchParams
  const kind: LetterKind = sp.get('kind') === 'internship_completion' ? 'internship_completion' : 'internship_offer'
  const d = await withTenant(actor, async (tx) => {
    const companies = await listCompanies(tx)
    const company = companies.find((c) => c.id === uuid(sp.get('company'))) ?? companies[0]
    return { companies, company, template: await getTemplate(tx, kind, uuid(sp.get('id')), company.id), templates: await listTemplates(tx, kind, company.id) }
  })
  return plain({
    kind, kinds: (Object.keys(LETTER_TITLE) as LetterKind[]).map((k) => ({ key: k, label: LETTER_TITLE[k] })),
    companies: d.companies.filter((c) => c.isActive || c.id === d.company.id).map((c) => ({ id: c.id, name: c.name, isDefault: c.isDefault, hasLetterhead: c.hasLetterhead })),
    companyId: d.company.id, templates: d.templates, template: d.template, variables: VARIABLES,
    can: { create: ok('create', 'lettertemplate'), update: ok('update', 'lettertemplate'), remove: ok('delete', 'lettertemplate'), companies: isSuper && ok('letters', 'setting') },
  })
})

// Staff app → Letter Templates → New template: { kind, name, companyId } (createLetterTemplateAction: starts from that
// company's Standard wording; lettertemplate:create). Returns the new template's id.
export const POST = staffRoute('Letter Templates', async ({ req }) => {
  const b = await body(req)
  const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  return unwrap(await createLetterTemplateAction(str('kind'), str('name'), str('companyId') || null)) ?? null
})
