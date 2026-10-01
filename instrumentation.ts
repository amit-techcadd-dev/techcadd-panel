import type { Instrumentation } from 'next'
import { log } from '@/lib/log'

// Any error that escapes a page render, route handler or server action lands here as one JSON log line.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  log.error('request.error', { path: request.path, method: request.method, route: context.routePath, kind: context.routeType, error })
}
