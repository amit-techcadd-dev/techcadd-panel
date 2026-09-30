import { sql } from 'drizzle-orm'
import { db } from './client'
import type { Role } from './schema'

export type Actor = {
  userId: string
  role: Role
  branchId: string | null // null only for super_admin
}

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Every business query runs through here. Inside one transaction we drop to the
 * non-superuser `techcadd_app` role (so RLS is enforced even if the login role
 * owns the tables) and publish who is asking. RLS policies read these settings.
 */
export async function withTenant<T>(actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const isSuper = actor.role === 'super_admin'
  if (!isSuper && !actor.branchId) throw new Error('withTenant: non-super actor needs a branchId')
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role techcadd_app`)
    await tx.execute(sql`select
      set_config('app.user_id', ${actor.userId}, true),
      set_config('app.role', ${actor.role}, true),
      set_config('app.branch_id', ${actor.branchId ?? ''}, true),
      set_config('app.is_super', ${isSuper ? 'true' : 'false'}, true)`)
    return fn(tx)
  })
}

/**
 * ONLY for pre-auth lookups (login by email) and background jobs. Never call
 * from request handlers that act on behalf of a user.
 */
export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role techcadd_app`)
    await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`)
    return fn(tx)
  })
}
