'use server'
// B2B partners (modules/b2b/service.ts): staff actions, and the partner portal's own (checked against the signed-in partner).
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { can } from '@/lib/auth/permissions'
import { getConfig, saveConfig } from '@/lib/config/store'
import { withSystem } from '@/lib/db/withTenant'
import { audit } from '@/lib/audit'
import { userMessage } from '@/lib/errors'
import {
  addPartnerLead, createPartner, partnerDetail, partnerFeeSheet, partnerLeadTimeline, partnerOf, placeB2bLead, rejectB2bLead, resetPartnerPassword, updatePartner,
  type B2bLeadInput, type PartnerInput,
} from '@/modules/b2b/service'

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try { return { ok: true, data: await fn() } } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
const fresh = () => { revalidatePath('/b2b'); revalidatePath('/partner') }

export async function createPartnerAction(input: PartnerInput) {
  const { actor } = await getActor()
  const r = await run(() => createPartner(actor, input)); if (r.ok) fresh(); return r
}
export async function updatePartnerAction(id: string, input: PartnerInput & { isActive?: boolean }) {
  const { actor } = await getActor()
  const r = await run(() => updatePartner(actor, id, input)); if (r.ok) fresh(); return r
}
export async function resetPartnerPasswordAction(id: string) {
  const { actor } = await getActor()
  return run(() => resetPartnerPassword(actor, id))
}
export async function placeB2bLeadAction(id: string, branchId: string) {
  const { actor } = await getActor()
  const r = await run(() => placeB2bLead(actor, id, branchId)); if (r.ok) { fresh(); revalidatePath('/leads') } return r
}
export async function rejectB2bLeadAction(id: string, reason: string) {
  const { actor } = await getActor()
  const r = await run(() => rejectB2bLead(actor, id, reason)); if (r.ok) fresh(); return r
}
export async function partnerDetailAction(id: string) {
  const { actor } = await getActor()
  return run(() => partnerDetail(actor, id))
}
/** A partner's fee sheet (name, when, a Word file's tables) for the B2B page. */
export async function partnerFeeSheetAction(id: string) {
  const { actor } = await getActor()
  return run(() => partnerFeeSheet(actor, id))
}
/** Settings → B2B: the default commission %. */
export async function saveB2bDefaultPctAction(pct: number): Promise<Result> {
  const { actor } = await getActor()
  if (!can(actor, 'commission', 'b2b')) return { ok: false, error: 'You cannot change the commission %' }
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { ok: false, error: 'Enter a % from 0 to 100' }
  const before = (await getConfig('b2b')).config.defaultPct
  await saveConfig('b2b', { defaultPct: Math.round(pct * 100) / 100 }, {}, actor.userId)
  await withSystem((tx) => audit(tx, actor, { action: 'update', entity: 'setting', after: { b2bDefaultPct: pct }, before: { b2bDefaultPct: before } }))
  fresh(); revalidatePath('/settings')
  return { ok: true }
}

// ---- the partner portal ----------------------------------------------------------------------------------------------
async function me() {
  const { session } = await getActor()
  if (session.role !== 'b2b_partner') throw new Error('Forbidden')
  const p = await partnerOf(session.userId)
  if (!p) throw new Error('Your partner account is switched off. Please contact the institute.')
  return { session, partner: p }
}
export async function partnerAddLeadAction(input: B2bLeadInput) {
  return run(async () => {
    const { partner } = await me()
    const res = await withSystem((tx) => addPartnerLead(tx, partner, input))
    if (res === 'skipped') throw new Error('You already sent a lead with this phone number')
    revalidatePath('/partner'); revalidatePath('/b2b')
  })
}
export async function partnerTimelineAction(leadId: string) {
  return run(async () => { const { session } = await me(); return partnerLeadTimeline(session.userId, leadId) })
}
