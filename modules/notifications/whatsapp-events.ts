// WhatsApp messages on events (lead, call, visit, registration, certificate; lib/notify/whatsapp.ts lists them).
// Queued in the outbox inside the event's own transaction, so a save that fails sends nothing, and delivered within
// a minute by the panel's scheduler. Nothing is queued while WhatsApp is off or the message is switched off in
// Settings, so switching it on later never sends old news. Imports of old data pass `quiet` and send nothing.
import { sql } from 'drizzle-orm'
import { getBranchChannels, getBranchWhatsapp, getConfig } from '@/lib/config/store'
import { notifications } from '@/lib/db/schema'
import type { Tx } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { todayIST } from '@/lib/ist'
import { branchWord, campaignText, waParams, waText, WA_MESSAGES, type WaCampaignParam, type WaEventKey } from '@/lib/notify/whatsapp'
import { paramsFor, type Recipient } from '@/modules/notifications/broadcasts'

export type WaEvent = {
  branchId: string
  personId?: string | null
  registrationId?: string | null
  phone: string | null | undefined
  vars: Record<string, string | null | undefined>
  /** What makes it the same message twice (the outbox never queues one key twice). */
  once: string
}

/**
 * Whether this message goes out at all: WhatsApp on, and the message not switched off in Settings. A branch head
 * office put on its own WhatsApp (Settings → Branch channels) needs its own account switched on (it never falls back
 * to head office's), and a message is off when either head office or the branch switched it off.
 */
export async function waOn(key: WaEventKey, branchId?: string | null) {
  try {
    const central = (await getConfig('whatsapp')).config
    if (branchId && (await getBranchChannels(branchId)).whatsapp === 'own') {
      const c = (await getBranchWhatsapp(branchId)).config
      return !!c.enabled && !c.off?.includes(key) && !central.off?.includes(key)
    }
    return !!central.enabled && !central.off?.includes(key)
  } catch {
    return false
  }
}

/** Queues one event message. Never fails the event: a problem is logged and the save goes on. Returns whether it was queued. */
export async function queueWhatsApp(tx: Tx, key: WaEventKey, e: WaEvent): Promise<boolean> {
  try {
    if (!e.phone?.replace(/\D/g, '')) return false
    if (!(await waOn(key, e.branchId))) return false
    const params = waParams(key, e.vars)
    // a savepoint: a refused insert must not spoil the event's own transaction
    const rows = await tx.transaction((sp) => sp.insert(notifications).values({
      branchId: e.branchId, personId: e.personId ?? null, registrationId: e.registrationId ?? null,
      channel: 'whatsapp', template: WA_MESSAGES[key].covers[0], toAddress: e.phone!, body: waText(key, params), params,
      dedupeKey: `wa:${key}:${e.once}`,
    }).onConflictDoNothing({ target: notifications.dedupeKey }).returning({ id: notifications.id }))
    return rows.length > 0
  } catch (err) {
    log.warn('whatsapp.queue_failed', { key, error: err instanceof Error ? err.message : String(err) })
    return false
  }
}

type PersonRow = { first_name: string; phone: string | null; branch: string }
const personOf = async (tx: Tx, personId: string, branchId: string) => (await tx.execute<PersonRow>(sql`
  select p.first_name, p.phone, b.name as branch from persons p, branches b where p.id = ${personId} and b.id = ${branchId}`)).rows[0] as PersonRow | undefined

/** "Thank you for choosing techcadd": a new lead or a random call. One a day per person, whichever came first. */
export async function thankForEnquiry(tx: Tx, branchId: string, personId: string) {
  if (!(await waOn('enquiry_thanks', branchId))) return false
  const p = await personOf(tx, personId, branchId)
  if (!p) return false
  return queueWhatsApp(tx, 'enquiry_thanks', { branchId, personId, phone: p.phone, vars: { first_name: p.first_name, branch: branchWord(p.branch) }, once: `${personId}:${todayIST()}` })
}

/** "Thank you for visiting": once a day per person. */
export async function thankForVisit(tx: Tx, branchId: string, personId: string) {
  if (!(await waOn('visit_thanks', branchId))) return false
  const p = await personOf(tx, personId, branchId)
  if (!p) return false
  return queueWhatsApp(tx, 'visit_thanks', { branchId, personId, phone: p.phone, vars: { first_name: p.first_name, branch: branchWord(p.branch) }, once: `${personId}:${todayIST()}` })
}

/** "You have successfully registered": once per registration. */
export async function confirmRegistration(tx: Tx, registrationId: string) {
  // whether it goes out depends on the branch (its own WhatsApp or head office's): queueWhatsApp checks, with it
  const [r] = (await tx.execute<PersonRow & { branch_id: string; person_id: string; reg_no: string; course: string | null }>(sql`
    select p.first_name, p.phone, b.name as branch, r.branch_id, r.person_id, r.reg_no, coalesce(co.title, r.custom_course_title, d.name) as course
    from registrations r join persons p on p.id = r.person_id join branches b on b.id = r.branch_id
      left join courses co on co.id = r.course_id left join departments d on d.id = r.department_id
    where r.id = ${registrationId}`)).rows
  if (!r) return false
  return queueWhatsApp(tx, 'registration', {
    branchId: r.branch_id, personId: r.person_id, registrationId, phone: r.phone,
    vars: { first_name: r.first_name, branch: branchWord(r.branch), reg_no: r.reg_no, course: r.course ?? 'your course' }, once: registrationId,
  })
}

/** "Your certificate has been issued", with the link to view / download it. Once per certificate request. */
export async function announceCertificate(tx: Tx, requestId: string, origin: string) {
  // whether it goes out depends on the branch (its own WhatsApp or head office's): queueWhatsApp checks, with it
  const [c] = (await tx.execute<{ first_name: string; phone: string | null; course: string | null; cert_no: string; hash: string; branch_id: string; person_id: string; registration_id: string }>(sql`
    select p.first_name, p.phone, coalesce(co.title, r.custom_course_title, d.name) as course, ce.cert_no, ce.verification_hash as hash,
      ce.branch_id, r.person_id, r.id as registration_id
    from certificates ce join registrations r on r.id = ce.registration_id join persons p on p.id = r.person_id
      left join courses co on co.id = r.course_id left join departments d on d.id = r.department_id
    where ce.request_id = ${requestId} and not ce.is_revoked`)).rows
  if (!c) return false
  return queueWhatsApp(tx, 'certificate', {
    branchId: c.branch_id, personId: c.person_id, registrationId: c.registration_id, phone: c.phone,
    vars: { first_name: c.first_name, course: c.course ?? 'your course', cert_no: c.cert_no, link: `${origin}/verify/${c.hash}/certificate` }, once: requestId,
  })
}

/**
 * "New lead received": a lead came from a website. One message to each staff number under Settings → WhatsApp → New
 * lead alert numbers (head office's), once per lead and number. {{3}} carries the course, location, branch and website.
 * The outbox needs a branch: the lead's, or - while it waits for one - the first branch set up.
 */
export async function alertNewWebLead(tx: Tx, lead: { id: string; name: string; phone: string | null; course: string | null; location: string | null; siteHost: string }, branchId: string | null) {
  try {
    if (!(await waOn('lead_alert', null))) return 0
    const numbers = (await getConfig('whatsapp')).config.leadAlertNumbers ?? []
    if (!numbers.length) return 0
    const b = (await tx.execute<{ id: string; name: string }>(branchId
      ? sql`select id, name from branches where id = ${branchId}`
      : sql`select id, name from branches where is_active order by created_at limit 1`)).rows[0]
    if (!b) return 0
    const details = [
      lead.course || 'Not given',
      lead.location ? `Location: ${lead.location}` : null,
      branchId ? `Branch: ${branchWord(b.name)}` : 'Branch: waiting for one (Web Leads)',
      `From: ${lead.siteHost}`,
    ].filter(Boolean).join(' | ')
    let n = 0
    for (const to of numbers) {
      if (await queueWhatsApp(tx, 'lead_alert', { branchId: b.id, phone: to, vars: { name: lead.name, phone: lead.phone || 'Not given', details }, once: `${lead.id}:${to}` })) n++
    }
    return n
  } catch (err) {
    log.warn('whatsapp.lead_alert_failed', { error: err instanceof Error ? err.message : String(err) })
    return 0
  }
}

/** Whether WhatsApp goes out for this branch at all (head office's account, or the branch's own when it has one). */
async function waEnabled(branchId: string) {
  try {
    if ((await getBranchChannels(branchId)).whatsapp === 'own') return !!(await getBranchWhatsapp(branchId)).config.enabled
    return !!(await getConfig('whatsapp')).config.enabled
  } catch {
    return false
  }
}

/**
 * The lead category's own WhatsApp message (Lead Categories → AiSensy campaign): sent the moment a random call or a
 * lead is saved in that category, or moved into it. Once per person and category, whatever happens after.
 * Never fails the save: a problem is logged and the save goes on.
 */
export async function sendCategoryMessage(tx: Tx, e: { categoryId: string | null | undefined; branchId: string; personId: string | null | undefined; courseId?: string | null; departmentId?: string | null }) {
  try {
    if (!e.categoryId || !e.personId) return false
    const [c] = (await tx.execute<{ campaign: string; params: WaCampaignParam[]; body: string | null; media_url: string | null; media_name: string | null }>(sql`
      select w.campaign, w.params, w.body, w.media_url, w.media_name from lead_categories c join wa_campaigns w on w.id = c.campaign_id
      where c.id = ${e.categoryId} and c.is_active and w.is_active`)).rows
    if (!c || !(await waEnabled(e.branchId))) return false
    const [r] = (await tx.execute<Recipient>(sql`
      select p.id as person_id, ${e.branchId}::uuid as branch_id, null::uuid as registration_id, p.phone, p.first_name, p.last_name, b.name as branch,
        (select coalesce((select title from courses where id = ${e.courseId ?? null}::uuid), (select name from departments where id = ${e.departmentId ?? null}::uuid))) as course,
        null::text as reg_no, null::int as balance
      from persons p, branches b where p.id = ${e.personId} and b.id = ${e.branchId}`)).rows
    if (!r?.phone?.replace(/\D/g, '')) return false
    const params = paramsFor(c, r, [])
    const media = c.media_url ? { url: c.media_url, filename: c.media_name || c.media_url.split('/').pop()?.split('?')[0] || 'file' } : null
    const rows = await tx.transaction((sp) => sp.insert(notifications).values({
      branchId: e.branchId, personId: e.personId, channel: 'whatsapp', template: 'lead_category', toAddress: r.phone,
      body: campaignText(c.body, params, c.campaign), params, campaign: c.campaign, media,
      dedupeKey: `cat:${e.categoryId}:${e.personId}`,
    }).onConflictDoNothing({ target: notifications.dedupeKey }).returning({ id: notifications.id }))
    return rows.length > 0
  } catch (err) {
    log.warn('whatsapp.category_failed', { error: err instanceof Error ? err.message : String(err) })
    return false
  }
}
