import { removeIpRuleAction, setIpRuleAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Sign-in Security → block or trust an IP: { ip, kind: 'block' | 'allow', reason? } (setIpRuleAction, the
// panel's "Block an IP" / "Trust an IP": the same checks, and the place of the IP is looked up after). Returns the IP.
export const POST = staffRoute('Sign-in Security', async ({ req }) => {
  const b = await body(req)
  if (typeof b.ip !== 'string' || (b.kind !== 'block' && b.kind !== 'allow')) throw new AppError(400, 'Enter the IP address', 'bad_request')
  const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim() : null
  return unwrap(await setIpRuleAction(b.ip, b.kind, reason)) ?? null
})

// Staff app → Sign-in Security → unblock an IP, or stop trusting it: ?ip= (removeIpRuleAction, the panel's
// "Unblock" / "Remove").
export const DELETE = staffRoute('Sign-in Security', async ({ url }) => {
  const ip = url.searchParams.get('ip') ?? ''
  if (!ip.trim()) throw new AppError(400, 'Say which IP', 'bad_request')
  return unwrap(await removeIpRuleAction(ip)) ?? null
})
