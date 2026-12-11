import { appSessionRoute, AppError, body } from '@/modules/portal/app-api'
import { dropDevice, isPushToken, saveDevice } from '@/modules/notifications/push'

export const dynamic = 'force-dynamic'

// The mobile app's phone notifications: POST { token, platform } when notifications are allowed on the phone (this
// phone now gets this person's notifications); DELETE { token } when signing out or turning them off in the app.
export const POST = appSessionRoute(async ({ req, ctx }) => {
  const b = await body(req)
  if (!isPushToken(b.token)) throw new AppError(400, 'Not a phone notification token', 'bad_request')
  await saveDevice(ctx.session.userId, b.token, b.platform === 'ios' ? 'ios' : 'android')
})

export const DELETE = appSessionRoute(async ({ req, ctx }) => {
  const b = await body(req)
  if (isPushToken(b.token)) await dropDevice(ctx.session.userId, b.token)
})
