// Dashboard, reports and graphs show money only with Reports → "See money". Without it the amounts are zeroed on the
// server (they never reach the page), and the page hides its money tiles and shows "—" in money cells.
import { can } from '@/lib/auth/permissions'
import type { Actor } from '@/lib/db/withTenant'

/** The keys that hold money (paise) in these reports; `total` only inside the payment-mode list. */
const MONEY_KEYS = new Set(['collected', 'fee', 'fees', 'due', 'lost', 'amount', 'pending', 'onHoldDue', 'discontinuedDue', 'feesCollected', 'pendingDues', 'deadDues', 'spent', 'netProfit', 'profit'])

/** A copy with every money value set to 0 (nested lists and objects too). */
export function zeroMoney<T>(value: T, extra: string[] = []): T {
  const keys = new Set([...MONEY_KEYS, ...extra])
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, keys.has(k) ? (typeof x === 'number' ? 0 : walk(zeroAll(x))) : walk(x)]))
    }
    return v
  }
  // a money object (e.g. feesCollected: { total, value, changePct }): every number in it is money
  const zeroAll = (v: unknown): unknown => (typeof v === 'number' ? 0 : Array.isArray(v) ? v.map(zeroAll) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, zeroAll(x)])) : v)
  return walk(value) as T
}

/** The report as it may be shown: money zeroed without "See money", and `money` saying which it is. */
export function withMoney<T extends object>(actor: Actor, data: T, extra: string[] = []): T & { money: boolean } {
  return seesMoney(actor) ? { ...data, money: true } : { ...zeroMoney(data, extra), money: false }
}

/** Whether this person sees money in reports. */
export const seesMoney = (actor: Actor) => can(actor, 'money', 'report')
