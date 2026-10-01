// The "your branch login" e-mail. Sent AFTER the branch is saved (outside the transaction), so a mail failure never
// loses the branch; the caller then shows the password on screen once instead.
import { log } from '@/lib/log'
import { providerFor } from '@/lib/notify/providers'
import type { BranchLogin } from './service'

type BranchInfo = { name: string; code: string; certCode: string | null; city: string | null; address: string | null; state: string | null; pincode: string | null; phone: string | null }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function welcomeMessage(b: BranchInfo, login: BranchLogin, origin: string) {
  const url = `${origin}/login`
  const where = [b.address, [b.city, b.state].filter(Boolean).join(', '), b.pincode].filter(Boolean).join(', ')
  const rows: [string, string][] = [
    ['Branch', `${b.name} (${b.code})`], ['Certificate code', b.certCode ?? b.code], ['Address', where], ['Branch phone', b.phone ?? '—'],
    ['Sign-in page', url], ['Username', login.email], ['One-time password', login.password],
  ]
  const text = `Hello ${login.name},\n\nYour techcadd branch login is ready.\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n` +
    `Sign in at ${url}. You will be asked to choose your own password straight away; the one-time password above then stops working.\n` +
    `Keep this e-mail private. If you did not expect it, tell your head office.\n\n- techcadd`
  const html = `<div style="font-family:Arial,sans-serif;color:#1a1f71;max-width:560px">
<h2 style="margin:0 0 8px">Your techcadd branch login is ready</h2><p>Hello ${esc(login.name)},</p>
<table cellpadding="6" style="border-collapse:collapse;font-size:14px">${rows.map(([k, v]) => `<tr><td style="color:#555">${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('')}</table>
<p><a href="${esc(url)}" style="display:inline-block;background:#1a1f71;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Sign in</a></p>
<p style="font-size:13px;color:#555">You will be asked to choose your own password straight away; the one-time password then stops working. Keep this e-mail private.</p></div>`
  return { to: login.email, body: text, html }
}

/** Sends it. Returns whether it went out (false when no e-mail provider is configured or the send failed). */
export async function sendBranchWelcome(b: BranchInfo, login: BranchLogin, origin: string): Promise<{ sent: boolean; error?: string }> {
  const provider = providerFor('email')
  if (!provider) return { sent: false, error: 'No e-mail server is configured (EMAIL_USER / EMAIL_PASS)' }
  const m = welcomeMessage(b, login, origin)
  const r = await provider.send({ channel: 'email', template: 'branch_welcome', ...m })
  if (!r.ok) log.error('branch_welcome_failed', { branch: b.code, error: r.error })
  else log.info('branch_welcome_sent', { branch: b.code })
  return r.ok ? { sent: true } : { sent: false, error: r.error }
}
