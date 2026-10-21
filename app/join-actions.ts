'use server'
// The student's side of a registration link (modules/registrations/links.ts). No sign-in: the link's token and the key
// of the browser that opened it first (kept by the page, in that browser) are checked on every step; limited per connection.
import { headers } from 'next/headers'
import { clientIpFrom } from '@/lib/client-ip'
import { userMessage } from '@/lib/errors'
import { underLimit } from '@/lib/redis'
import { openRegLink, submitRegLink, type PublicLink } from '@/modules/registrations/links'

/** Opening the page: the first browser gets its key; the same browser (with its key) opens it again; others are turned away. */
export async function openRegLinkAction(token: string, key: string | null): Promise<PublicLink> {
  const ip = clientIpFrom(await headers()) ?? 'unknown'
  if (!(await underLimit(`reglink-open:${ip}`, 60, 3600))) return { ok: false, why: 'Too many tries from this connection: please try again later.' }
  try {
    return await openRegLink(String(token), key ? String(key) : null)
  } catch (e) {
    return { ok: false, why: userMessage(e, 'Could not open the link. Please try again.') }
  }
}

/** Sending the details. Problems come back per field, so the page can mark them. */
export async function submitRegLinkAction(token: string, key: string | null, details: unknown): Promise<{ ok: true } | { ok: false; error: string; fields?: Record<string, string> }> {
  const ip = clientIpFrom(await headers()) ?? 'unknown'
  if (!(await underLimit(`reglink-send:${ip}`, 20, 3600))) return { ok: false, error: 'Too many tries from this connection: please try again later.' }
  try {
    await submitRegLink(String(token), key ? String(key) : null, details)
    return { ok: true }
  } catch (e) {
    const issues = (e as { issues?: { message: string; path?: (string | number)[] }[] }).issues
    if (issues) return { ok: false, error: issues.length === 1 ? issues[0].message : `${issues.length} fields need your attention.`, fields: Object.fromEntries(issues.map((i) => [String(i.path?.[0] ?? ''), i.message])) }
    return { ok: false, error: userMessage(e, 'Could not send your details. Please try again.') }
  }
}
