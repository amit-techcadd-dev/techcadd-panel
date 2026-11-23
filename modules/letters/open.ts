import 'server-only'
import { sql } from 'drizzle-orm'
import { getActor } from '@/lib/auth/current'
import { UUID } from '@/lib/auth/acting'
import { withSystem, withTenant, type Actor } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { letterFor } from '@/modules/letters/service'
import { ownsRegistration } from '@/modules/portal/study'

/**
 * One internship letter for the person asking (the print page and its PDF): a student only their own, and only once
 * issued (never a draft); staff with Internship Requests. null when not found or not theirs.
 */
export async function openLetter(id: string, kind: string) {
  const { actor: me } = await getActor()
  const student = me.role === 'student'
  if (!UUID.test(id)) return null
  let l
  if (student) {
    const office: Actor = { userId: me.userId, role: 'super_admin', branchId: null }
    const [i] = (await withSystem((tx) => tx.execute<{ registration_id: string | null }>(sql`select registration_id from internships where id = ${id}`))).rows
    if (!i?.registration_id || !(await withTenant(me, (tx) => ownsRegistration(tx, i.registration_id!)))) return null
    l = await withSystem((tx) => letterFor(tx, office, id, kind).catch(() => null))
    if (l?.draft) return null
  } else {
    const { actor } = await requirePage('Internship Requests')
    l = await withTenant(actor, (tx) => letterFor(tx, actor, id, kind).catch(() => null))
  }
  return l ? { l, student } : null
}
