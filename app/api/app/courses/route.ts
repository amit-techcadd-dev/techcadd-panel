import { withTenant } from '@/lib/db/withTenant'
import { appRoute } from '@/modules/portal/app-api'
import { myStudy } from '@/modules/portal/study'

export const dynamic = 'force-dynamic'

// Each enrolment: course, branch, batches and trainers, classes and attendance, grades, syllabus, tests, letters.
export const GET = appRoute(async ({ ctx: { actor } }) => withTenant(actor, (tx) => myStudy(tx, actor)))
