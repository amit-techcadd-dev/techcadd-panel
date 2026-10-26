import { markMyTopicsAction } from '@/app/actions'
import { AppError, appRoute, body, unwrap } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// { topicIds: string[], done: boolean }: the student ticks syllabus topics done (or not). With the trainer's tick a topic is complete and locked.
export const POST = appRoute<{ registrationId: string }>(async ({ req, params }) => {
  const b = await body(req)
  if (!Array.isArray(b.topicIds) || typeof b.done !== 'boolean') throw new AppError(400, 'Send topicIds (a list) and done (true or false)', 'bad_request')
  unwrap(await markMyTopicsAction(params.registrationId, b.topicIds.map(String), b.done))
})
