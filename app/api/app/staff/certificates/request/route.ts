import { requestCertificateAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Requests → Request certificate: the panel's own step (the course's own wording is printed;
// a different course name or tools is asked for in the panel). Returns what still blocks it, if anything.
export const POST = staffRoute('Certificate Requests', async ({ req }) => unwrap(await requestCertificateAction(String((await body(req)).registrationId ?? ''))) ?? [])
