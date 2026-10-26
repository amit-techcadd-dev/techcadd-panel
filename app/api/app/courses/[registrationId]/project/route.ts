import { submitMyProjectAction } from '@/app/actions'
import { appRoute, body, unwrap } from '@/modules/portal/app-api'
import type { ProjectInput } from '@/modules/academics/service'

export const dynamic = 'force-dynamic'

// { title, tools }: the student names their capstone project for the trainer to check (changeable until approved).
export const POST = appRoute<{ registrationId: string }>(async ({ req, params }) => {
  unwrap(await submitMyProjectAction(params.registrationId, (await body(req)) as ProjectInput))
})
