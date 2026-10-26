import { askHelpAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { appRoute, body, unwrap } from '@/modules/portal/app-api'
import { listHelp, type HelpInput } from '@/modules/teaching/service'

export const dynamic = 'force-dynamic'

// The student's help requests (project, doubts, career) and the trainers who offered to help.
export const GET = appRoute(async ({ ctx: { actor } }) => withTenant(actor, (tx) => listHelp(tx, actor)))

// { kind, title, details, registrationId? }: asks the trainers for help (they are told by e-mail).
export const POST = appRoute(async ({ req }) => unwrap(await askHelpAction((await body(req)) as HelpInput)))
