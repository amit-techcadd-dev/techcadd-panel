// The student's e-mail is their portal login: when the e-mail on record changes, the login moves to the new one in the
// same step. The old e-mail stops signing in, everyone signed in with it is signed out, a password-reset link already
// sent there is dead, and both addresses are told (through the outbox, so a mail problem never undoes the change).
import { randomUUID } from 'crypto'
import { eq } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { notifications, persons, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { assertEmailFree } from '@/lib/email-taken'
import { mailButton, plainText } from '@/lib/notify/layout'

/**
 * Moves the portal login of a student to `newEmail`. Returns the old and new e-mail, or null when there is no login to
 * move (none made yet, or it uses this e-mail already). Throws when the e-mail is empty or belongs to another student login.
 */
export async function moveLoginEmail(tx: Tx, actor: Actor, personId: string, newEmail: string | null | undefined): Promise<{ from: string; to: string } | null> {
  const [p] = await tx.select({ userId: persons.userId, branchId: persons.branchId, firstName: persons.firstName }).from(persons).where(eq(persons.id, personId))
  if (!p?.userId) return null
  const to = (newEmail ?? '').trim().toLowerCase()
  if (!to) throw new Error('This student signs in to the portal with this e-mail, so it cannot be left empty. Enter the new e-mail.')
  const [u] = await tx.select({ email: users.email, isStudent: users.isStudent }).from(users).where(eq(users.id, p.userId))
  if (u && u.email.toLowerCase() === to) return null
  if (u && !u.isStudent) throw new Error('This login is a staff login: its e-mail is not changed here')
  await assertEmailFree(tx, to, p.userId, true)
  // moving password_changed_at voids every open session and reset link; the password itself stays the same
  const moved = u ? await tx.update(users).set({ email: to, passwordChangedAt: new Date() }).where(eq(users.id, p.userId)).returning({ id: users.id }) : []
  if (!moved.length) throw new Error('The portal login of this student belongs to another branch: that branch or head office changes the e-mail')
  await audit(tx, actor, { action: 'change_login_email', entity: 'user', entityId: p.userId, before: { email: u.email }, after: { email: to, personId } })

  const site = process.env.APP_URL?.replace(/\/$/, '')
  const hello = `Hello ${plainText(p.firstName)},\n\n`
  const row = { branchId: p.branchId, personId, channel: 'email' as const, template: 'login_email_changed', subject: 'techcadd — your login e-mail was changed' }
  const once = `login_email:${p.userId}:${randomUUID()}`
  await tx.insert(notifications).values([
    { ...row, toAddress: to, dedupeKey: `${once}:new`,
      body: `${hello}The e-mail of your techcadd student portal login was changed. From now on sign in with this e-mail:\n\n${to}\n\nYour old e-mail does not sign in any more. Your password is the same; if you do not know it, use "Forgot password" on the sign-in page.${site ? `\n\n${mailButton('Sign in', `${site}/login`)}` : ''}\n\nIf you did not ask for this change, contact your techcadd branch.\n\n- techcadd` },
    // the old address may belong to someone else (a typing mistake), so the new one is not named
    { ...row, toAddress: u.email, dedupeKey: `${once}:old`,
      body: `${hello}The e-mail of your techcadd student portal login was changed by your branch. This e-mail address does not sign in any more; use the new one.\n\nIf you did not ask for this change, contact your techcadd branch.\n\n- techcadd` },
  ])
  return { from: u.email, to }
}
