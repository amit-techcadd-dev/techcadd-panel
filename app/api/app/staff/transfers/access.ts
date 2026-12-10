import 'server-only'
import type { ModuleKey } from '@/lib/panel/modules'
import { AppError } from '@/modules/portal/app-api'
import type { StaffCtx } from '@/modules/portal/staff-app-api'

/** A step reachable from more than one panel page (e.g. accepting a transfer: Transfers or Student Requests). */
export function needPage(ctx: StaffCtx, ...pages: ModuleKey[]) {
  if (!pages.some((p) => ctx.modules.includes(p))) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
}

export const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
