import { redirect } from 'next/navigation'
import { ForcedChangeScreen } from '@/components/change-password'
import { StudentPortal } from '@/components/student-portal'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { myClasses } from '@/modules/academics/service'
import { myPortal, myProfile } from '@/modules/portal/service'

export const dynamic = 'force-dynamic'

// "/" : students get their portal; staff go to their dashboard (each panel page has its own URL).
export default async function Home() {
  const { session: s, actor, mustChange } = await getActor({ allowMustChange: true })
  if (mustChange) return <ForcedChangeScreen name={s.name} />
  if (s.role !== 'student') redirect('/dashboard')
  // The database only returns this student's rows (student RLS), whatever this code asks for.
  const { items, classes, profile } = await withTenant(actor, async (tx) => ({ items: await myPortal(tx, actor), classes: await myClasses(tx, actor), profile: await myProfile(tx, actor) }))
  return <StudentPortal name={s.name} items={items} classes={classes} profile={profile} />
}
