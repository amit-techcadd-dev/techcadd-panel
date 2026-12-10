import { postNoticeAction } from '@/app/campus-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Campus Connect → Notices → Post an announcement (postNoticeAction): { collegeId ('' = every college),
// title, body, mail (also e-mail their contacts) }.
export const POST = staffRoute('Campus Connect', async ({ req }) => {
  const b = await body(req)
  unwrap(await postNoticeAction({ collegeId: typeof b.collegeId === 'string' && b.collegeId ? b.collegeId : null, title: typeof b.title === 'string' ? b.title : '', body: typeof b.body === 'string' ? b.body : null, mail: b.mail === true }))
  return null
})
