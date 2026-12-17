import { sql } from 'drizzle-orm'
import type { Tx } from './withTenant'

/**
 * Runs `fn` with nested-loop joins off. Row security makes the planner think a branch has a few dozen students when it
 * has thousands, so for a list joined to the eligibility views it picks a nested loop that compares every student with
 * every other (millions of rows, seconds). Hash joins read each table once: the same list in a fraction of a second.
 * Only for queries over whole lists; the setting is back to normal afterwards, for the rest of the transaction.
 */
export async function withHashJoins<T>(tx: Tx, fn: () => Promise<T>): Promise<T> {
  await tx.execute(sql`set local enable_nestloop = off`)
  try {
    return await fn()
  } finally {
    await tx.execute(sql`set local enable_nestloop = on`)
  }
}

/**
 * The certificate eligibility of each student of a SHORT list (registration alias `r`), as `alias`: looked up student by
 * student through the key. Joined the plain way (on e.registration_id = r.id) the view is worked out for every student of
 * the database first and then compared with each listed one. `offset 0` is what keeps the planner from turning it back
 * into that join. For a whole list use the plain join inside withHashJoins.
 */
export const eligibilityOf = (alias: 'e' | 'el') =>
  sql`left join lateral (select v.* from v_certificate_eligibility v where v.registration_id = r.id offset 0) ${sql.raw(alias)} on true`
