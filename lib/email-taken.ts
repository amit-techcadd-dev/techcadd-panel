// One e-mail = one staff login, and one student login (0156: a student hired as an employee keeps their e-mail - the
// two logins may share it). Every place that gives a login an e-mail (staff, student portal, branch admin) checks it
// here, among logins of the same kind, and says who has it: first in the caller's own transaction (it sees logins made in it), then across all
// branches (a branch user's own view cannot see other branches' logins: those are only said to exist, not named).
import { sql } from 'drizzle-orm'
import { withSystem, type Tx } from '@/lib/db/withTenant'

const ownerIn = async (tx: Tx, email: string, exceptUserId?: string | null, student = false) => (await tx.execute<{ name: string }>(sql`
  select name from users where lower(email) = lower(${email.trim()}) and is_student = ${student} and deleted_at is null and id is distinct from ${exceptUserId ?? null}::uuid limit 1`)).rows[0]?.name ?? null

/**
 * Who already uses this e-mail (other than `exceptUserId`), or null when it is free: the name when the caller can see
 * that login anyway, else only "a login in another branch" (no names from other branches).
 */
export async function emailOwner(tx: Tx, email: string, exceptUserId?: string | null, student = false): Promise<string | null> {
  return (await ownerIn(tx, email, exceptUserId, student)) ?? ((await withSystem((sys) => ownerIn(sys, email, exceptUserId, student))) ? 'a login in another branch' : null)
}

export const emailTakenMessage = (email: string, owner: string) => `${email.trim()} is already used in the system by ${owner}. Use a different e-mail.`

/** Throws "<e-mail> is already used in the system by <name>. Use a different e-mail." when it is taken. */
export async function assertEmailFree(tx: Tx, email: string, exceptUserId?: string | null, student = false) {
  const owner = await emailOwner(tx, email, exceptUserId, student)
  if (owner) throw new Error(emailTakenMessage(email, owner))
}
