'use server'
// The student's side of a registration link (modules/registrations/links.ts). No sign-in: the link's token, and a key in
// a cookie of the browser that opened it first, are checked on every step; limited per connection.
import { cookies, headers } from 'next/headers'
import { clientIpFrom } from '@/lib/client-ip'
import { userMessage } from '@/lib/errors'
import { underLimit } from '@/lib/redis'
import { openRegLink, submitRegLink, type PublicLink } from '@/modules/registrations/links'

const cookieName = (token: string) => `reglink_${String(token).slice(0, 12).replace(/[^\w-]/g, '')}`

/** Opening the page: the first browser gets its key (kept 7 days, for this link only); any other is turned away. */
export async function openRegLinkAction(token: string): Promise<PublicLink> {
  const ip = clientIpFrom(await headers()) ?? 'unknown'
  if (!(await underLimit(`reglink-open:${ip}`, 60, 3600))) return { ok: false, why: 'Too many tries from this connection: please try again later.' }
  const jar = await cookies()
  const res = await openRegLink(String(token), jar.get(cookieName(token))?.value ?? null)
  if (res.ok && res.key) jar.set(cookieName(token), res.key, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/join', maxAge: 7 * 86400 })
  return res.ok ? { ...res, key: null } : res
}

export async function submitRegLinkAction(token: string, details: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const ip = clientIpFrom(await headers()) ?? 'unknown'
  if (!(await underLimit(`reglink-send:${ip}`, 20, 3600))) return { ok: false, error: 'Too many tries from this connection: please try again later.' }
  try {
    await submitRegLink(String(token), (await cookies()).get(cookieName(token))?.value ?? null, details)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: userMessage(e, 'Could not send your details. Please try again.') }
  }
}
