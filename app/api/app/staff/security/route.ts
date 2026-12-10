import { withTenant } from '@/lib/db/withTenant'
import { FREE_TRIES, LADDER, listLoginLog, loginSecurity, STEP } from '@/modules/auth/guard'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const RESULTS = ['success', 'failed', 'locked', 'blocked_ip', 'two_factor'] as const

// Staff app → Sign-in Security (as app/(panel)/login-logs, head office): every sign-in attempt with its IP, place and
// device (50 a page, newest first), the accounts and IPs locked right now, the blocked and trusted IPs, today's counts
// and the lock ladder. ?q= (e-mail, name or IP), ?result= (success | failed | locked | blocked_ip | two_factor),
// ?from=&to= (YYYY-MM-DD), ?page= (1 = first, as the panel). The same services the panel page reads.
export const GET = staffRoute('Sign-in Security', async ({ ctx: { actor }, url }) => {
  const sp = url.searchParams
  const result = sp.get('result') ?? ''
  const from = sp.get('from') ?? '', to = sp.get('to') ?? ''
  const q = {
    q: (sp.get('q') ?? '').trim().slice(0, 120),
    result: (RESULTS as readonly string[]).includes(result) ? (result as (typeof RESULTS)[number]) : ('' as const),
    from: DAY.test(from) ? from : '', to: DAY.test(to) ? to : '',
    page: Math.min(10_000, Math.max(1, Math.floor(Number(sp.get('page')) || 1))),
  }
  const [log, sec] = await withTenant(actor, async (tx) => [await listLoginLog(tx, actor, q), await loginSecurity(tx, actor)] as const)
  return plain({ log, page: q.page, rules: sec.rules, locks: sec.locks, stats: sec.stats, ladder: { free: FREE_TRIES, step: STEP, waits: [...LADDER] } })
})
