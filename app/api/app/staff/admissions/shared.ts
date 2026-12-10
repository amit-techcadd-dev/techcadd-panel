// Staff app → admissions intake (Random Call, Leads, Visited Enquiry, Web Leads, Lead Distribution, Transferred Leads,
// Team Progress, Overdues, Calendar, Lead Categories): small helpers its routes share.
import 'server-only'
import { AppError } from '@/modules/portal/app-api'
import type { StaffCtx } from '@/modules/portal/staff-app-api'
import type { ModuleKey } from '@/lib/panel/modules'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Lets in whoever opens at least one of these panel pages (the same rule as the panel's menu). */
export function anyPage(ctx: StaffCtx, pages: ModuleKey[]) {
  if (!pages.some((p) => ctx.modules.includes(p))) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
}

/** A search parameter, trimmed ('' = not given). */
export const param = (url: URL, k: string, max = 100) => (url.searchParams.get(k) ?? '').trim().slice(0, max)

/** ?page= (0 = first). */
export const pageOf = (url: URL) => Math.max(0, Math.floor(Number(url.searchParams.get('page')) || 0))

/** One of the allowed values, else ''. */
export const oneOf = <T extends string>(v: string, allowed: readonly T[]): T | '' => ((allowed as readonly string[]).includes(v) ? (v as T) : '')

/** Lead Distribution: head office works in the branch picked in the app (none = every branch), as the panel's branch
 * filter would; anyone else is kept to their own branch by the service. */
export const inBranch = (ctx: StaffCtx, b: Record<string, unknown>) => ({ ...b, branchId: ctx.isSuper ? ctx.actor.branchId ?? null : null, branchIds: undefined })
