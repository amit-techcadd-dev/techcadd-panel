import { sql } from 'drizzle-orm'
import { dropCache } from '../cache'
import { db } from './client'
import type { Role } from './schema'

export type Actor = {
  userId: string
  role: Role
  branchId: string | null // null only for super_admin
  personId?: string | null // set for student logins: the database then only shows that person's rows
  ownOnly?: boolean // working in a second branch for their own work only: the database shows only their own work there
  roles?: string[] // every role the person holds
  perms?: string[] // live union of those roles' permissions; when absent, the default role definitions apply
  onlineBranches?: string[] // the branches an Online Academic Manager looks after; empty / absent = every branch
}

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Every business query runs through here. Inside one transaction we drop to the
 * non-superuser `techcadd_app` role (so RLS is enforced even if the login role
 * owns the tables) and publish who is asking. RLS policies read these settings.
 */
/**
 * The class modes this person's students are limited to ("online,hybrid"), from the role ticks registration:modeonline /
 * modeoffline / modehybrid; '' = every student (none ticked, all three ticked, or head office). Read by the RLS rule of 0170.
 */
function classModes(actor: Actor, isSuper: boolean): string {
  if (isSuper) return ''
  const modes = (['online', 'offline', 'hybrid'] as const).filter((m) => actor.perms?.includes(`registration:mode${m}`))
  return modes.length === 3 ? '' : modes.join(',')
}

/** The branches whose online students this person runs ("uuid,uuid"; '' = every branch). Read by the rules of 0179. */
function onlineBranches(actor: Actor, isSuper: boolean): string {
  // the Online Academic Manager runs the online students of every branch: the branches picked on the login no longer
  // limit what they see (they still say which branches' own managers stop running online students: app_online_covered)
  void actor; void isSuper
  return ''
}

/** Applies the tenant context to an open transaction. Exported so tests use the exact production path. */
export async function applyTenant(tx: Tx, actor: Actor) {
  const isSuper = actor.role === 'super_admin'
  if (!isSuper && !actor.branchId) throw new Error('withTenant: non-super actor needs a branchId')
  await tx.execute(sql`set local role techcadd_app`)
  await tx.execute(sql`select
    set_config('app.user_id', ${actor.userId}, true),
    set_config('app.role', ${actor.role}, true),
    set_config('app.branch_id', ${actor.branchId ?? ''}, true),
    set_config('app.is_super', ${isSuper ? 'true' : 'false'}, true),
    set_config('app.person_id', ${actor.personId ?? ''}, true),
    set_config('app.own_only', ${actor.ownOnly ? 'true' : 'false'}, true),
    set_config('app.batch_online', ${actor.perms?.includes('batch:online') ? 'true' : 'false'}, true),
    set_config('app.class_modes', ${classModes(actor, isSuper)}, true),
    set_config('app.online_branches', ${onlineBranches(actor, isSuper)}, true)`)
}

/** True when this transaction has written anything (it was given a transaction id). */
const wrote = async (tx: Tx) => (await tx.execute<{ w: boolean }>(sql`select txid_current_if_assigned() is not null as w`)).rows[0]?.w === true

/** Runs `fn` in a transaction; once one that wrote commits, the shared cache (lib/cache.ts) is emptied. */
async function inTransaction<T>(setup: (tx: Tx) => Promise<void>, fn: (tx: Tx) => Promise<T>): Promise<T> {
  let changed = false
  const out = await db.transaction(async (tx) => {
    await setup(tx)
    const r = await fn(tx)
    changed = await wrote(tx)
    return r
  })
  if (changed) dropCache()
  return out
}

export async function withTenant<T>(actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return inTransaction((tx) => applyTenant(tx, actor), fn)
}

/**
 * ONLY for pre-auth lookups (login by email) and background jobs. Never call
 * from request handlers that act on behalf of a user.
 */
export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return inTransaction(async (tx) => {
    await tx.execute(sql`set local role techcadd_app`)
    await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`)
  }, fn)
}

/**
 * Inside a person's own transaction: runs `fn` with head office's reach over every branch, then puts their own reach
 * back. ONLY after the server has checked the tick and the record itself, for a step that by its nature lands in
 * another branch (a lead handed to a branch: its person and Lead are made there).
 */
export async function withBranchReach<T>(tx: Tx, fn: () => Promise<T>): Promise<T> {
  const [prev] = (await tx.execute<{ s: string | null }>(sql`select current_setting('app.is_super', true) as s`)).rows
  await tx.execute(sql`select set_config('app.is_super', 'true', true)`)
  try { return await fn() } finally { await tx.execute(sql`select set_config('app.is_super', ${prev?.s ?? 'false'}, true)`) }
}
