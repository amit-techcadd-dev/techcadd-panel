import { registrationLettersAction, saveRegistrationEditAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Edit registration, as the panel's Edit window: the project certificate, mode of classes, class time and
// internship letters (Registration → Edit), and (Change course) the courses with the fees now.
export const GET = staffRoute<{ id: string }>('Registration', async ({ ctx: { actor }, params }) => {
  const d = unwrap(await registrationLettersAction(params.id))
  const catalogs = await withTenant(actor, (tx) => cachedCatalogs(tx))
  return plain({ ...d, classModes: catalogs.classModes })
})

// Body: { projectCertificate, classModeId, classStartTime ('HH:MM' | null), classMinutesPerDay, classDaysPerWeek,
// offer, completion, offerTemplateId, completionTemplateId, companyId } (saveRegistrationEditAction)
export const POST = staffRoute<{ id: string }>('Registration', async ({ req, params }) => {
  const b = await body(req)
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null)
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return unwrap(await saveRegistrationEditAction(params.id, {
    projectCertificate: b.projectCertificate === true, classModeId: s(b.classModeId),
    classStartTime: s(b.classStartTime), classMinutesPerDay: n(b.classMinutesPerDay), classDaysPerWeek: n(b.classDaysPerWeek),
    offer: b.offer === true, completion: b.completion === true, offerTemplateId: s(b.offerTemplateId), completionTemplateId: s(b.completionTemplateId), companyId: s(b.companyId),
  }))
})
