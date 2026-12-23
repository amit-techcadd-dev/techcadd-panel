'use server'
// A B2B partner's public links (modules/b2b/service.ts): /refer/<code> (lead form) and /refer/<code>/register (the whole
// registration form). No sign-in: the partner's code is checked on every step; limited per connection.
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { clientIpFrom } from '@/lib/client-ip'
import { userMessage } from '@/lib/errors'
import { underLimit } from '@/lib/redis'
import { openReferForm, sendReferLead, sendReferRegistration, type B2bLeadInput, type ReferForm } from '@/modules/b2b/service'

const ip = async () => clientIpFrom(await headers()) ?? 'unknown'
const BUSY = 'Too many tries from this connection: please try again later.'
type Sent = { ok: true } | { ok: false; error: string; fields?: Record<string, string> }
const failed = (e: unknown, fallback: string): Sent => {
  const issues = (e as { issues?: { message: string; path?: (string | number)[] }[] }).issues
  if (issues) return { ok: false, error: issues.length === 1 ? issues[0].message : `${issues.length} fields need your attention.`, fields: Object.fromEntries(issues.map((i) => [String(i.path?.[0] ?? ''), i.message])) }
  return { ok: false, error: userMessage(e, 'Could not send your details. Please try again.') }
}

export async function openReferAction(code: string): Promise<ReferForm> {
  if (!(await underLimit(`refer-open:${await ip()}`, 120, 3600))) return { ok: false, why: BUSY }
  try { return await openReferForm(String(code)) } catch (e) { return { ok: false, why: userMessage(e, 'Could not open the link. Please try again.') } }
}

export async function sendReferLeadAction(code: string, input: B2bLeadInput): Promise<Sent> {
  if (!(await underLimit(`refer-send:${await ip()}`, 30, 3600))) return { ok: false, error: BUSY }
  try {
    if ((await sendReferLead(String(code), input)) === 'skipped') return { ok: false, error: 'Your details were already sent. Thank you! The institute will contact you.' }
    revalidatePath('/b2b'); revalidatePath('/partner')
    return { ok: true }
  } catch (e) { return failed(e, 'Could not send your details. Please try again.') }
}

export async function sendReferRegistrationAction(code: string, details: unknown): Promise<Sent> {
  if (!(await underLimit(`refer-send:${await ip()}`, 30, 3600))) return { ok: false, error: BUSY }
  try {
    await sendReferRegistration(String(code), details)
    revalidatePath('/b2b'); revalidatePath('/partner')
    return { ok: true }
  } catch (e) { return failed(e, 'Could not send your details. Please try again.') }
}
