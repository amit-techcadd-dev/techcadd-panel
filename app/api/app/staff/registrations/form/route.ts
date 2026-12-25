import { sql } from 'drizzle-orm'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { cachedCatalogs } from '@/modules/catalog/service'
import { listTemplates } from '@/modules/letters/service'
import { callForRegistration, enquiryForRegistration, upcomingRegNo } from '@/modules/registrations/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → New registration: what the panel's /registrations/new page hands its form (the lists to choose from, the
// registration number the student will get, the branch, the internship-letter templates) and, when it starts from a
// lead or visited enquiry (?enquiryId=, also ?leadId=) or a random call (?callId=), that student's details.
// The same tick as the page: Registration → Admit / register.
export const GET = staffRoute('Registration', async ({ ctx: { actor, ok }, url }) => {
  if (!ok('create', 'registration')) throw new AppError(403, 'Registering students needs “Admit / register” (Registration).', 'forbidden')
  const sp = url.searchParams
  const enquiryId = sp.get('enquiryId') || sp.get('leadId') || ''
  const callId = sp.get('callId') || ''
  const d = await withTenant(actor, async (tx) => {
    const branch = actor.branchId ? (await tx.execute<{ name: string }>(sql`select name from branches where id = ${actor.branchId}::uuid`)).rows[0]?.name ?? null : null
    return {
      catalogs: await cachedCatalogs(tx), regNo: await upcomingRegNo(tx, actor), templates: await listTemplates(tx), branch,
      enquiry: enquiryId ? await enquiryForRegistration(tx, actor, enquiryId) : null,
      call: callId && ok('read', 'call') ? await callForRegistration(tx, actor, callId) : null,
    }
  })
  if (enquiryId && !d.enquiry) throw new AppError(404, 'This lead or enquiry cannot be registered: it is not found, is marked dead, or is registered already.', 'not_found')
  if (callId && !d.call) throw new AppError(404, 'This random call cannot be registered: it is not found or is an enquiry already.', 'not_found')
  return plain({
    today: todayIST(), regNo: d.regNo, branch: d.branch, needsBranch: !actor.branchId,
    departments: d.catalogs.departments, courses: d.catalogs.courses, classModes: d.catalogs.classModes, occupationTypes: d.catalogs.occupationTypes,
    // enquiry sources: a direct registration says how the student came (their lead is made with that source)
    sources: d.catalogs.sources,
    templates: d.templates.map((t) => ({ id: t.id, kind: t.kind, name: t.name, companyId: t.companyId, companyName: t.companyName })),
    enquiry: d.enquiry, call: d.call,
    can: { calls: ok('read', 'call'), leads: ok('read', 'enquiry'), pii: ok('pii', 'registration') },
  })
})
