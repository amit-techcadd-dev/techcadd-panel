'use server'
// Bulk actions on the rows ticked in a list (components/use-selection.ts). Each one runs the SAME service function as
// the single-row action, row by row, each row in its own transaction: every per-row rule and permission check still
// applies, a row that breaks a rule is skipped with the reason, and the others go through. At most BULK_MAX ids,
// each a uuid. The tick is also checked up front, so someone without it gets one clear "no" instead of n failures.
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getActor } from '@/lib/auth/current'
import { can, type Action, type Resource } from '@/lib/auth/permissions'
import { branchEmailBlock } from '@/lib/config/store'
import { withTenant, type Actor, type Tx } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { markPrinted, waitingIds } from '@/modules/certificates/printing'
import { markCompleted } from '@/modules/registrations/completion'
import { transitionRegistration } from '@/modules/registrations/service'
import { deleteRegistration, deleteUser, deleteWebLeadSoft } from '@/modules/ops/recycle'
import { deleteCall, deleteLead, transitionEnquiry } from '@/modules/enquiries/service'
import { deleteCollegeLead } from '@/modules/college-leads/service'
import { setUserActive } from '@/modules/users/service'
import type { ActionResult } from '@/app/actions'

const BULK_MAX = 200 // = components/use-selection.ts
export type BulkOutcome = { done: number; skipped: { id: string; reason: string }[] }

const idList = z.array(z.string().uuid('Not a valid row')).min(1, 'Tick at least one row').max(BULK_MAX, `At most ${BULK_MAX} rows at once`)

/** Runs `one` for every id, each in its own transaction; a row that fails is skipped with its reason. */
async function eachRow(actor: Actor, rawIds: unknown, need: [Action, Resource], one: (tx: Tx, id: string) => Promise<unknown | false>, opts: { gate?: boolean } = {}): Promise<ActionResult<BulkOutcome>> {
  const parsed = idList.safeParse(rawIds)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Not a valid list of rows' }
  if (!can(actor, need[0], need[1])) return { ok: false, error: 'You do not have the tick for this (Roles & permissions)' }
  if (opts.gate) { const error = await branchEmailBlock(actor); if (error) return { ok: false, error } }
  const out: BulkOutcome = { done: 0, skipped: [] }
  for (const id of [...new Set(parsed.data)]) {
    try {
      const r = await withTenant(actor, (tx) => one(tx, id))
      if (r === false) out.skipped.push({ id, reason: 'nothing to do' })
      else out.done++
    } catch (e) {
      out.skipped.push({ id, reason: userMessage(e, 'could not be done', 'bulk.error') })
    }
  }
  return { ok: true, data: out }
}

const fresh = (path = '/', kind: 'layout' | 'page' = 'layout') => revalidatePath(path, kind)

// ---- Print Certificates ------------------------------------------------------------------------------------------
/** Mark the ticked certificates printed without downloading them (each kind it still needs). */
export async function bulkMarkPrintedAction(ids: string[]) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['complete', 'printing'], async (tx, id) => {
    const kinds = await markPrinted(tx, actor, id)
    if (!kinds.length) throw new Error('already printed')
  })
  if (res.ok) fresh('/print-certificates', 'page')
  return res
}

/** Every certificate still waiting that matches the queue's search: marked printed without downloading. */
export async function markAllPrintedAction(search: string) {
  const { actor } = await getActor()
  if (!can(actor, 'complete', 'printing')) return { ok: false as const, error: 'You do not have the tick for this (Roles & permissions)' }
  const q = String(search ?? '').slice(0, 80)
  let ids: string[]
  try { ids = await withTenant(actor, (tx) => waitingIds(tx, actor, { q, branchId: actor.branchId })) }
  catch (e) { return { ok: false as const, error: userMessage(e, 'Could not read the queue', 'bulk.error') } }
  if (!ids.length) return { ok: true as const, data: { done: 0, skipped: [] } satisfies BulkOutcome }
  const out: BulkOutcome = { done: 0, skipped: [] }
  // the same per-certificate step as the ticked ones, in batches the size of one bulk action
  for (let i = 0; i < ids.length; i += BULK_MAX) {
    const r = await eachRow(actor, ids.slice(i, i + BULK_MAX), ['complete', 'printing'], async (tx, id) => {
      const kinds = await markPrinted(tx, actor, id)
      if (!kinds.length) throw new Error('already printed')
    })
    if (!r.ok) return r
    out.done += r.data!.done
    out.skipped.push(...r.data!.skipped)
  }
  fresh('/print-certificates', 'page')
  return { ok: true as const, data: out }
}

// ---- Registrations -----------------------------------------------------------------------------------------------
/** Active / on hold / discontinued for every ticked registration; a row that cannot move there is skipped. */
export async function bulkRegistrationStatusAction(ids: string[], to: 'active' | 'on_hold' | 'discontinued', note: string | null) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['status', 'registration'], (tx, id) => transitionRegistration(tx, actor, { registrationId: id, to, note: note?.trim() || null }), { gate: true })
  if (res.ok && res.data!.done) fresh()
  return res
}

/** Mark every ticked registration's course completed, with one reason for all; only active / on hold ones move. */
export async function bulkCompleteRegistrationsAction(ids: string[], note: string) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['complete', 'registration'], (tx, id) => markCompleted(tx, actor, { registrationId: id, note }), { gate: true })
  if (res.ok && res.data!.done) fresh()
  return res
}

/** Delete the ticked registrations (to the Recycle Bin), with one reason for all. */
export async function bulkDeleteRegistrationsAction(ids: string[], reason: string) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['delete', 'registration'], (tx, id) => deleteRegistration(tx, actor, id, reason), { gate: true })
  if (res.ok && res.data!.done) fresh()
  return res
}

// ---- Leads & enquiries, random calls -----------------------------------------------------------------------------
/** Contacted / demo / dead for every ticked lead (the statuses that need nothing more than a note). */
export async function bulkLeadStatusAction(ids: string[], to: 'contacted' | 'demo' | 'dead', note: string | null) {
  const { actor } = await getActor()
  if (!['contacted', 'demo', 'dead'].includes(to)) return { ok: false as const, error: 'Pick Contacted, Demo or Dead' }
  const res = await eachRow(actor, ids, ['status', 'enquiry'], (tx, id) => transitionEnquiry(tx, actor, { enquiryId: id, to, note: note?.trim() || null }), { gate: true })
  if (res.ok && res.data!.done) fresh()
  return res
}

/** reason: given = the registered ones are deleted with their registrations (that reason); empty = they are skipped. */
export async function bulkDeleteLeadsAction(ids: string[], reason = '') {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['delete', 'enquiry'], (tx, id) => deleteLead(tx, actor, id, { withRegistrations: reason || null }), { gate: true })
  if (res.ok && res.data!.done) fresh()
  return res
}

export async function bulkDeleteCallsAction(ids: string[]) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['delete', 'call'], (tx, id) => deleteCall(tx, actor, id), { gate: true })
  if (res.ok && res.data!.done) fresh()
  return res
}

// ---- Website and college leads -----------------------------------------------------------------------------------
export async function bulkDeleteWebLeadsAction(ids: string[]) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['delete', 'weblead'], (tx, id) => deleteWebLeadSoft(tx, actor, id), { gate: true })
  if (res.ok && res.data!.done) fresh('/web-leads', 'page')
  return res
}

export async function bulkDeleteCollegeLeadsAction(ids: string[]) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['delete', 'collegelead'], (tx, id) => deleteCollegeLead(tx, actor, id))
  if (res.ok && res.data!.done) { fresh('/college-leads', 'page'); fresh('/leads', 'page'); fresh('/campus-connect') }
  return res
}

// ---- Staff logins ------------------------------------------------------------------------------------------------
/** Switch the ticked staff logins off (or back on). One's own login is skipped by the service's own rule. */
export async function bulkUserActiveAction(ids: string[], active: boolean) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['status', 'user'], (tx, id) => setUserActive(tx, actor, id, !!active), { gate: true })
  if (res.ok && res.data!.done) fresh()
  return res
}

/** Delete the ticked staff logins (to the Recycle Bin). */
export async function bulkDeleteUsersAction(ids: string[]) {
  const { actor } = await getActor()
  const res = await eachRow(actor, ids, ['delete', 'user'], (tx, id) => deleteUser(tx, actor, id), { gate: true })
  if (res.ok && res.data!.done) fresh()
  return res
}
