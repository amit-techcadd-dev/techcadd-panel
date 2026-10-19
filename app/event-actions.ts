'use server'
// Seminars & workshops and Certificate Designs (modules/events/service.ts): thin server actions, as in app/actions.ts.
// The public sign-up (joinEventAction) needs no sign-in: it is limited per address and checks everything itself.
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { getActor } from '@/lib/auth/current'
import { appOrigin } from '@/lib/app-url'
import { clientIpFrom } from '@/lib/client-ip'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { log } from '@/lib/log'
import { providerFor } from '@/lib/notify/providers'
import { underLimit } from '@/lib/redis'
import {
  archiveDesign, createEvent, eventCertificateMail, fetchDesignImage, issueParticipantCertificate, joinEvent, markMailed, setEventOpen, updateEvent,
  type EventInput, type JoinInput, type JoinResult,
} from '@/modules/events/service'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    return { ok: false, error: userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}

/** E-mails a participant their certificate, after the response (best effort: the page shows it anyway). */
async function mailLater(participantId: string) {
  const origin = await appOrigin()
  after(async () => {
    try {
      const m = await eventCertificateMail(participantId, origin)
      if (!m) return
      const mail = await providerFor('email', m.branchId)
      if (!mail) return markMailed(participantId, 'E-mail is not set up (Settings → E-mail)')
      const r = await mail.send({ channel: 'email', to: m.to, template: 'event_certificate', subject: m.subject, body: m.body })
      await markMailed(participantId, r.ok ? null : r.error)
    } catch (e) {
      log.warn('event.mail_failed', { participantId, error: e instanceof Error ? e.message : String(e) })
      await markMailed(participantId, 'Sending failed').catch(() => {})
    }
  })
}

// ---- Certificate Designs -----------------------------------------------------------------------------------------
// (saving goes through /api/cert-designs: a design with pictures is bigger than a server action takes)

export async function archiveDesignAction(id: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => archiveDesign(tx, actor, id)))
  if (res.ok) revalidatePath('/certificate-designs')
  return res
}

/** A picture from a link, as a data: URL for the editor. */
export async function fetchDesignImageAction(link: string) {
  const { actor } = await getActor()
  if (!(await underLimit(`design-image:${actor.userId}`, 60, 3600))) return { ok: false as const, error: 'Too many pictures fetched: try again in an hour' }
  return run(() => fetchDesignImage(actor, link))
}

// ---- Events --------------------------------------------------------------------------------------------------------

export async function saveEventAction(id: string | null, input: EventInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (id ? (await updateEvent(tx, actor, id, input), id) : createEvent(tx, actor, input))))
  if (res.ok) revalidatePath('/events', 'layout')
  return res
}

export async function setEventOpenAction(id: string, open: boolean) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => setEventOpen(tx, actor, id, open)))
  if (res.ok) revalidatePath('/events', 'layout')
  return res
}

/** Issues the certificate when it is due but missing, and e-mails it (again). */
export async function resendEventCertificateAction(participantId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => issueParticipantCertificate(tx, actor, participantId)))
  if (res.ok) { await mailLater(participantId); revalidatePath('/events', 'layout') }
  return res
}

// ---- The public page /e/<token> ----------------------------------------------------------------------------------

export async function joinEventAction(token: string, input: JoinInput): Promise<ActionResult<JoinResult>> {
  const ip = clientIpFrom(await headers())
  if (!(await underLimit(`event-join:${ip ?? 'unknown'}`, 30, 3600))) return { ok: false, error: 'Too many sign-ups from this connection: please try again later' }
  const res = await run(() => joinEvent(String(token), input, ip))
  if (res.ok && res.data!.mail) await mailLater(res.data!.participantId)
  return res
}
