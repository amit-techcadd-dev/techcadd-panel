import type { Instrumentation } from 'next'
import { log } from '@/lib/log'

// The panel's own scheduler (daily jobs at the times in Settings → Scheduled jobs, webhooks every minute). It runs in
// the production server; in development only when SCHEDULER=on.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.NODE_ENV !== 'production' && process.env.SCHEDULER !== 'on') return
  const { startScheduler } = await import('@/lib/scheduler')
  startScheduler()
}

// Any error that escapes a page render, route handler or server action lands here as one JSON log line.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  log.error('request.error', { path: request.path, method: request.method, route: context.routePath, kind: context.routeType, error })
}
