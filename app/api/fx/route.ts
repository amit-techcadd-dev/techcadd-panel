import { CURRENCIES } from '@/lib/display'
import { log } from '@/lib/log'

export const dynamic = 'force-dynamic'

// Today's rates from the rupee, for showing amounts in another currency (display only). Fetched at most every 6 hours
// from a public rates service; when that cannot be reached, the last rates (or fixed fallback rates) are used and said so.
const FALLBACK: Record<string, number> = { INR: 1, USD: 0.0119, EUR: 0.0110, GBP: 0.0093, AED: 0.0437, CAD: 0.0165, AUD: 0.0182 }
let memo: { at: number; rates: Record<string, number>; date: string; live: boolean } | null = null

export async function GET() {
  if (!memo || Date.now() - memo.at > 6 * 3600_000) {
    try {
      const r = await fetch('https://open.er-api.com/v6/latest/INR', { signal: AbortSignal.timeout(5000), cache: 'no-store' })
      const j = (await r.json()) as { result?: string; rates?: Record<string, number>; time_last_update_utc?: string }
      if (j.result !== 'success' || !j.rates) throw new Error('no rates')
      memo = { at: Date.now(), rates: Object.fromEntries(CURRENCIES.map((c) => [c.key, j.rates![c.key] ?? FALLBACK[c.key]])), date: j.time_last_update_utc ?? new Date().toUTCString(), live: true }
    } catch (e) {
      log.warn('fx_rates_failed', { error: e instanceof Error ? e.message : String(e) })
      memo = memo ? { ...memo, at: Date.now() - 5 * 3600_000 } : { at: Date.now() - 5 * 3600_000, rates: FALLBACK, date: 'fixed rates (the rates service could not be reached)', live: false }
    }
  }
  return Response.json({ base: 'INR', rates: memo.rates, date: memo.date, live: memo.live }, { headers: { 'Cache-Control': 'private, max-age=3600' } })
}
