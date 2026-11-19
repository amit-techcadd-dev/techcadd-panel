// Escalations to head office: one alert to every super admin and to the escalation contacts set in Settings
// (E-mail → Escalation e-mails, WhatsApp → Escalation numbers). Best effort: what it says is also in the panel
// (the bell, Courses, Help Desk, Overdues), so a message that cannot go out never stops the work. Run it after
// the change is saved (next/server's after) or from a job.
import { sql } from 'drizzle-orm'
import { getConfig } from '@/lib/config/store'
import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { providerFor } from '@/lib/notify/providers'
import { underLimit } from '@/lib/redis'
import { queueWhatsApp } from '@/modules/notifications/whatsapp-events'

export type HeadOfficeAlert = {
  /** Sent once per key (repeats within 10 minutes are dropped). */
  key: string
  subject: string
  lines: string[]
  link: { label: string; url: string }
  /** Also mail every super admin (the daily escalation mail already does that itself). */
  superAdmins?: boolean
  /** false: WhatsApp only (the caller mails them itself). */
  emails?: boolean
  branchId?: string | null
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** The escalation contacts from Settings: e-mails (lower-case, each once) and 10-digit mobiles. */
export async function escalationContacts() {
  const [e, w] = await Promise.all([getConfig('email'), getConfig('whatsapp')])
  return { emails: [...new Set((e.config.escalationEmails ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean))], numbers: [...new Set(w.config.escalationNumbers ?? [])] }
}

export async function alertHeadOffice(a: HeadOfficeAlert): Promise<{ mails: number; whatsapp: number }> {
  let mails = 0, whatsapp = 0
  try {
    if (!(await underLimit(`hoalert:${a.key}`, 1, 600))) return { mails, whatsapp }
    const { emails, numbers } = await escalationContacts()
    const supers = a.superAdmins ? await withSystem(async (tx) => (await tx.execute<{ email: string; name: string }>(sql`
      select distinct u.email, u.name from users u join user_roles r on r.user_id = u.id and r.role = 'super_admin'
      where u.is_active and u.deleted_at is null and u.email is not null`)).rows) : []
    const to = new Map<string, string>()
    for (const s of supers) if (s.email) to.set(s.email.toLowerCase(), s.name)
    if (a.emails !== false) for (const e of emails) if (!to.has(e)) to.set(e, 'Head office')

    const mail = to.size ? await providerFor('email', null) : null
    if (mail) {
      for (const [addr, name] of to) {
        const body = [`Hello ${name},`, '', a.subject, '', ...a.lines, '', `${a.link.label}: ${a.link.url}`].join('\n')
        const html = `<div style="font-family:Arial,sans-serif;font-size:13px;color:#1f2937"><p>Hello ${esc(name)},</p><p><b>${esc(a.subject)}</b></p><ul style="margin:0;padding-left:18px">${a.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p style="margin-top:18px"><a href="${esc(a.link.url)}" style="background:#10186a;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">${esc(a.link.label)}</a></p></div>`
        const r = await mail.send({ channel: 'email', to: addr, subject: a.subject, body, html, template: 'head_office_alert' }).catch((e: unknown) => ({ ok: false as const, error: String(e), retryable: true }))
        if (r.ok) mails++
        else log.warn('head_office_alert.mail_failed', { to: addr, error: r.error })
      }
    }

    if (numbers.length) {
      whatsapp = await withSystem(async (tx) => {
        // the outbox needs a branch: the one it is about, or the first set up
        const b = (await tx.execute<{ id: string }>(a.branchId
          ? sql`select id from branches where id = ${a.branchId}`
          : sql`select id from branches where is_active order by created_at limit 1`)).rows[0]
        if (!b) return 0
        let n = 0
        const details = [...a.lines, a.link.url].join(' | ')
        for (const phone of numbers) if (await queueWhatsApp(tx, 'head_office_alert', { branchId: b.id, phone, vars: { subject: a.subject, details }, once: `${a.key}:${Math.floor(Date.now() / 600000)}:${phone}` })) n++
        return n
      })
    }
  } catch (e) {
    log.warn('head_office_alert.failed', { key: a.key, error: e instanceof Error ? e.message : String(e) })
  }
  return { mails, whatsapp }
}

/** A branch sent a syllabus change for head office to approve (topics, the file, or both: one alert per 10 minutes). */
export async function alertSyllabusChange(courseId: string, userId: string, origin: string) {
  const c = await withSystem(async (tx) => (await tx.execute<{ id: string; course: string; by: string | null; branch: string | null; branch_id: string | null; n: number | null; file_action: string | null; file_name: string | null }>(sql`
    select s.id, c.title as course, u.name as by, b.name as branch, s.branch_id, jsonb_array_length(s.topics) as n, s.file_action, s.file_name
    from syllabus_changes s join courses c on c.id = s.course_id left join users u on u.id = s.proposed_by left join branches b on b.id = s.branch_id
    where s.course_id = ${courseId}::uuid and s.proposed_by = ${userId}::uuid and s.status = 'pending' order by s.updated_at desc limit 1`)).rows[0])
  if (!c) return
  const what = [c.n != null ? `${c.n} topic${Number(c.n) === 1 ? '' : 's'}` : null, c.file_action === 'replace' ? `new file “${c.file_name}”` : c.file_action === 'remove' ? 'file to be removed' : null].filter(Boolean).join(', ')
  await alertHeadOffice({
    key: `syllabus:${c.id}`, superAdmins: true, branchId: c.branch_id,
    subject: `Syllabus change waiting for approval: ${c.course}`,
    lines: [`Course: ${c.course}`, `Sent by: ${c.by ?? 'someone'}${c.branch ? ` (${c.branch})` : ''}`, ...(what ? [`Change: ${what}`] : []), 'It reaches every branch only once head office approves it.'],
    link: { label: 'Open Courses to approve', url: `${origin}/courses` },
  })
}

/** A ticket escalated to head office by hand. */
export async function alertTicketEscalated(ticketId: string, note: string, origin: string) {
  const t = await withSystem(async (tx) => (await tx.execute<{ ticket_no: string; subject: string; priority: string; branch: string | null; branch_id: string }>(sql`
    select t.ticket_no, t.subject, t.priority, b.name as branch, t.branch_id from support_tickets t left join branches b on b.id = t.branch_id where t.id = ${ticketId}::uuid`)).rows[0])
  if (!t) return
  await alertHeadOffice({
    key: `ticket:${ticketId}`, superAdmins: true, branchId: t.branch_id,
    subject: `Ticket escalated to head office: ${t.ticket_no}`,
    lines: [`${t.ticket_no}: ${t.subject}`, `Branch: ${t.branch ?? '-'} · priority ${t.priority}`, `Why: ${note.trim()}`],
    link: { label: 'Open Help Desk', url: `${origin}/help-desk` },
  })
}
