// Birthday wishes. Each morning (with the fee reminders job) every active student whose birthday it is gets a
// birthday e-mail — once a year per e-mail address, whatever the number of runs — and on that day the student
// portal opens with a celebration. Born on 29 February: celebrated on 28 February in other years. Dates in India time.
import { sql } from 'drizzle-orm'
import { notifications } from '@/lib/db/schema'
import type { Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** Is `today` (YYYY-MM-DD) this date of birth's birthday? */
export function isBirthday(dob: string | null | undefined, today = todayIST()) {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return false
  const md = dob.slice(5, 10), t = today.slice(5, 10)
  if (md === t) return true
  return md === '02-29' && t === '02-28' && !leap(Number(today.slice(0, 4)))
}

/** The age reached today (null when the date of birth looks wrong). */
export function ageOn(dob: string, today = todayIST()) {
  const age = Number(today.slice(0, 4)) - Number(dob.slice(0, 4)) - (today.slice(5, 10) < dob.slice(5, 10) && !isBirthday(dob, today) ? 1 : 0)
  return age > 0 && age < 120 ? age : null
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function birthdayText(firstName: string, branch: string) {
  return `Dear ${firstName},

Happy Birthday! 🎉🎂

Everyone at ${branch} wishes you a wonderful day and a year full of learning, success and happiness. Keep shining, keep growing — we are proud to be a part of your journey.

Have a fantastic birthday!

Warm wishes,
Team techcadd`
}

/** The festive mail body (it goes inside the usual techcadd frame: logo on top, the do-not-reply note below). */
export function birthdayHtml(firstName: string, branch: string) {
  const name = esc(firstName), from = esc(branch)
  const dot = (c: string) => `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${c};margin:0 4px"></span>`
  return `
<div style="text-align:center;font-size:44px;line-height:1.1;letter-spacing:6px">🎈🎉🎂🎁🎈</div>
<div style="margin:18px 0 6px;text-align:center">${['#f43f5e', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899'].map(dot).join('')}</div>
<h1 style="margin:10px 0 4px;text-align:center;font-family:Georgia,'Times New Roman',serif;font-size:34px;line-height:1.2;color:#1a1f71">Happy Birthday, ${name}!</h1>
<p style="margin:0 0 22px;text-align:center;font-size:16px;color:#e11d48;font-weight:bold">Wishing you a day as wonderful as you are</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:linear-gradient(135deg,#fff1f2,#eef2ff);background-color:#fdf2f8;border-radius:14px">
<tr><td style="padding:22px 24px;font-size:15px;line-height:1.6;color:#1f2433">
<p style="margin:0 0 12px">Dear ${name},</p>
<p style="margin:0 0 12px">Everyone at <b>${from}</b> wishes you a very <b>happy birthday</b>! May this year bring you new skills, big wins and lots of happiness.</p>
<p style="margin:0">Keep shining, keep growing — we are proud to be a part of your journey. 🌟</p>
</td></tr></table>
<p style="margin:24px 0 4px;text-align:center;font-size:30px">🥳</p>
<p style="margin:0;text-align:center;color:#1a1f71;font-weight:bold">Warm wishes,<br>Team techcadd</p>`
}

/**
 * Queues today's birthday e-mails: students with an active or on-hold registration, a date of birth and an e-mail.
 * Safe to run any number of times: one wish per e-mail address per year (the dedupe key).
 */
export async function queueBirthdayWishes(tx: Tx, today = todayIST()) {
  const year = today.slice(0, 4)
  const md = today.slice(5, 10)
  const feb28 = md === '02-28' && !leap(Number(year))
  const rows = (await tx.execute<{ person_id: string; branch_id: string; registration_id: string; first_name: string; email: string; branch: string }>(sql`
    select distinct on (lower(p.email)) p.id as person_id, p.branch_id, r.id as registration_id, p.first_name, p.email, b.name as branch
    from persons p join registrations r on r.person_id = p.id and r.status in ('active', 'on_hold') and r.deleted_at is null
      join branches b on b.id = p.branch_id
    where p.deleted_at is null and p.email is not null and p.email like '%@%' and p.dob is not null
      and (to_char(p.dob, 'MM-DD') = ${md} ${feb28 ? sql`or to_char(p.dob, 'MM-DD') = '02-29'` : sql``})
    order by lower(p.email), r.created_at desc`)).rows
  let queued = 0
  for (const r of rows) {
    const branch = r.branch
    const inserted = await tx.insert(notifications).values({
      branchId: r.branch_id, personId: r.person_id, registrationId: r.registration_id, channel: 'email', template: 'birthday', toAddress: r.email,
      body: birthdayText(r.first_name, branch), html: birthdayHtml(r.first_name, branch), dedupeKey: `bday:${r.email.toLowerCase()}:${year}`,
    }).onConflictDoNothing({ target: notifications.dedupeKey }).returning({ id: notifications.id })
    queued += inserted.length
  }
  return { birthdays: rows.length, birthdayQueued: queued }
}
