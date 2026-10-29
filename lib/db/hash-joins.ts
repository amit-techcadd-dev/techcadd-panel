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
