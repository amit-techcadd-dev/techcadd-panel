// Campus Connect's e-mails. Best effort everywhere: what they say is also on the portal or in the panel, so a mail that
// cannot go out never stops the work. Callers run these after answering the person (next/server's after) or from a job.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { mailButton } from '@/lib/notify/layout'
import { providerFor } from '@/lib/notify/providers'
import { underLimit } from '@/lib/redis'
import { fillTemplate, resolveTemplate } from '@/modules/templates/service'
import { campusRemindersDue } from './service'

export type StaffTab = 'bookings' | 'requests' | 'colleges' | 'inbox'

/** How a mail greets someone: their first name, or all of it when it opens with a title ("Dr. A. K. Sharma"). */
export const greetingName = (name: string) => { const first = name.trim().split(/\s+/)[0]; return /[.()]/.test(first) ? name.trim() : first }

const COLLEGE_GUIDE = 'campus-connect-college-guide.pdf'
export const COLLEGE_GUIDE_PATH = `/guides/${COLLEGE_GUIDE}`
let guide: Promise<Buffer | null> | null = null
/** The college's how-to guide, read once. Null when it cannot be read: the mail then goes with the link only. */
export const collegeGuide = () => (guide ??= readFile(path.join(process.cwd(), 'public', 'guides', COLLEGE_GUIDE)).catch(() => null))

export type ApprovedMail = { name: string; email: string; college: string; manager: { name: string; phone: string | null; email: string | null } | null }
/** What goes out when a login is approved: the success message, with the guide as a PDF. Pure, so it can be tested and previewed. */
export async function approvedMail(c: ApprovedMail, origin: string) {
  const t = await withSystem((tx) => resolveTemplate(tx, 'campus_approved_email', null))
  const m = c.manager
  const vars = {
    first_name: greetingName(c.name), name: c.name, college: c.college, email: c.email,
    login_link: mailButton('Sign in to Campus Connect', `${origin}/login`), guide_link: mailButton('Open the how-to guide', `${origin}${COLLEGE_GUIDE_PATH}`),
    contact_line: m ? `Your techcadd contact: ${[m.name, m.phone, m.email].filter(Boolean).join(', ')}` : 'Need help? Write to us under Help & Support once you sign in.',
  }
  const file = await collegeGuide()
  return { subject: fillTemplate(t.subject, vars), body: fillTemplate(t.body, vars), attachments: file ? [{ filename: 'Campus Connect - College Guide.pdf', content: file, contentType: 'application/pdf' }] : [] }
}

/** Sends the success mail and says what happened, so whoever approved can see it: 'sent', 'off' (e-mail not set up) or 'failed'. */
export async function mailApprovedNow(c: ApprovedMail, origin: string): Promise<'sent' | 'off' | 'failed'> {
  try {
    const mail = await providerFor('email', null)
    if (!mail) return 'off'
    const r = await mail.send({ channel: 'email', to: c.email, template: 'campus_approved', ...await approvedMail(c, origin) })
    if (r.ok) return 'sent'
    log.warn('campus.approved_mail_failed', { error: r.error })
    return 'failed'
  } catch (e) {
    log.warn('campus.approved_mail_failed', { error: e instanceof Error ? e.message : String(e) })
    return 'failed'
  }
}

/** Every active contact of a college (none: of every college). */
export async function mailCollegeNow(collegeId: string | null, notice: { title: string; body: string }, origin: string) {
  try {
    const mail = await providerFor('email', null)
    if (!mail) return
    const { to, t } = await withSystem(async (tx) => ({
      to: (await tx.execute<{ email: string; name: string; college: string }>(sql`select k.email, k.name, c.name as college from campus_contacts k join colleges c on c.id = k.college_id where k.status = 'active' and (${collegeId}::uuid is null or k.college_id = ${collegeId}::uuid) limit 2000`)).rows,
      t: await resolveTemplate(tx, 'campus_notice_email', null),
    }))
    for (const k of to) {
      const vars = { first_name: greetingName(k.name), name: k.name, college: k.college, title: notice.title, details: notice.body, portal_link: origin ? mailButton('Open Campus Connect', `${origin}/campus`) : '' }
      await mail.send({ channel: 'email', to: k.email, template: 'campus_notice', subject: fillTemplate(t.subject, vars), body: fillTemplate(t.body, vars) })
    }
  } catch (e) {
    log.warn('campus.mail_failed', { error: e instanceof Error ? e.message : String(e) })
  }
}

/** One person, about their own account. `button` is optional: the words on it and where it goes. */
export async function mailAccountNow(c: { name: string; email: string }, statusLine: string, button?: { label: string; url: string }) {
  try {
    const mail = await providerFor('email', null)
    if (!mail) return
    const t = await withSystem((tx) => resolveTemplate(tx, 'campus_account_email', null))
    const vars = { first_name: greetingName(c.name), name: c.name, status_line: statusLine, login_link: button ? mailButton(button.label, button.url) : '' }
    await mail.send({ channel: 'email', to: c.email, template: 'campus_account', subject: fillTemplate(t.subject, vars), body: fillTemplate(t.body, vars) })
  } catch (e) {
    log.warn('campus.account_mail_failed', { error: e instanceof Error ? e.message : String(e) })
  }
}

/** Everyone who can act on Campus Connect: something is waiting for them. Capped per hour, so a burst of sign-ups cannot flood them. */
export async function mailStaffNow(title: string, details: string, tab: StaffTab, origin: string) {
  try {
    if (!(await underLimit('campus-staff-mail', 60, 3600))) return
    const mail = await providerFor('email', null)
    if (!mail) return
    const { to, t } = await withSystem(async (tx) => ({
      to: (await tx.execute<{ email: string; name: string }>(sql`select distinct u.email, u.name from users u join user_roles ur on ur.user_id = u.id join roles ro on ro.key = ur.role
        where u.is_active and u.deleted_at is null and (ro.kind = 'super' or 'campus:staff' = any(ro.permissions) or 'campus:approve' = any(ro.permissions)) limit 25`)).rows,
      t: await resolveTemplate(tx, 'campus_staff_email', null),
    }))
    for (const u of to) {
      const vars = { name: greetingName(u.name), title, details, link: origin ? mailButton('Open Campus Connect', `${origin}/campus-connect?tab=${tab}`) : '' }
      await mail.send({ channel: 'email', to: u.email, template: 'campus_staff', subject: fillTemplate(t.subject, vars), body: fillTemplate(t.body, vars) })
    }
  } catch (e) {
    log.warn('campus.staff_mail_failed', { error: e instanceof Error ? e.message : String(e) })
  }
}

/** The daily job: the day-before reminder and the feedback reminder, each sent once. */
export async function sendCampusReminders() {
  const origin = process.env.APP_URL?.replace(/\/$/, '') ?? ''
  const due = await withSystem((tx) => campusRemindersDue(tx))
  for (const r of due) {
    await mailCollegeNow(r.collegeId, { title: r.title, body: r.body }, origin)
    if (r.trainer) await mailAccountNow(r.trainer, `${r.title}. ${r.body.replace(/\n/g, ' · ')}`)
  }
  return { campusReminders: due.length }
}
