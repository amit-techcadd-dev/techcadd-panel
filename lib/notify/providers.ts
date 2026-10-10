// One interface, swapped by configuration (insti.md §7). Adapters call the vendor HTTP API directly.
// NOTE: these have not been exercised against live vendor accounts (no credentials in this environment);
// the queue, dedupe and status handling around them are tested with a fake provider.

export type Channel = 'whatsapp' | 'sms' | 'email'
export type Outgoing = { channel: Channel; to: string; body: string; template: string; subject?: string; html?: string }
export type SendResult = { ok: true; ref?: string } | { ok: false; error: string; retryable: boolean }

export interface Provider {
  readonly name: string
  send(m: Outgoing): Promise<SendResult>
}

const digits = (p: string) => p.replace(/\D/g, '').replace(/^0+/, '').replace(/^(?=\d{10}$)/, '91')

async function post(url: string, init: RequestInit): Promise<{ status: number; json: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) })
  return { status: res.status, json: await res.json().catch(() => null) }
}

/** Meta WhatsApp Cloud API. Business-initiated messages must use an approved template. */
const whatsapp: Provider | null =
  process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID
    ? {
        name: 'whatsapp-cloud',
        async send(m) {
          const { status, json } = await post(`https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messaging_product: 'whatsapp', to: digits(m.to), type: 'template',
              template: { name: process.env.WHATSAPP_TEMPLATE ?? m.template, language: { code: 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: m.body }] }] },
            }),
          })
          const ref = (json as { messages?: { id: string }[] } | null)?.messages?.[0]?.id
          return status < 300 && ref ? { ok: true, ref } : { ok: false, error: `WhatsApp HTTP ${status}`, retryable: status >= 500 || status === 429 }
        },
      }
    : null

/** MSG91 transactional SMS (Flow API). */
const sms: Provider | null =
  process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID
    ? {
        name: 'msg91',
        async send(m) {
          const { status, json } = await post('https://control.msg91.com/api/v5/flow/', {
            method: 'POST',
            headers: { authkey: process.env.MSG91_AUTH_KEY!, 'Content-Type': 'application/json' },
            body: JSON.stringify({ template_id: process.env.MSG91_TEMPLATE_ID, recipients: [{ mobiles: digits(m.to), message: m.body }] }),
          })
          const ok = status < 300 && (json as { type?: string } | null)?.type === 'success'
          return ok ? { ok: true, ref: (json as { message?: string }).message } : { ok: false, error: `MSG91 HTTP ${status}`, retryable: status >= 500 || status === 429 }
        },
      }
    : null

const SUBJECT: Record<string, string> = { ops_alert: 'techcadd — system alert', password_reset: 'techcadd — reset your password', branch_welcome: 'techcadd — your branch login' }
const subjectOf = (m: Outgoing) => m.subject ?? SUBJECT[m.template] ?? 'techcadd — fee reminder'

/**
 * Any SMTP mailbox (EMAIL_USER / EMAIL_PASS; Gmail by default: use a Google "app password", not the account password).
 * EMAIL_HOST / EMAIL_PORT override the server; MAIL_FROM overrides the sender address.
 */
const smtp: Provider | null =
  process.env.EMAIL_USER && process.env.EMAIL_PASS
    ? (() => {
        let transport: import('nodemailer').Transporter | null = null
        const port = Number(process.env.EMAIL_PORT ?? 465)
        return {
          name: 'smtp',
          async send(m: Outgoing): Promise<SendResult> {
            try {
              const nodemailer = await import('nodemailer')
              transport ??= nodemailer.createTransport({
                host: process.env.EMAIL_HOST ?? 'smtp.gmail.com', port, secure: port === 465,
                auth: { user: process.env.EMAIL_USER!, pass: process.env.EMAIL_PASS! },
                connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
              })
              const info = await transport.sendMail({
                from: { name: 'techcadd', address: process.env.MAIL_FROM || process.env.EMAIL_USER! },
                to: m.to, subject: subjectOf(m), text: m.body, ...(m.html ? { html: m.html } : {}),
              })
              return { ok: true, ref: info.messageId }
            } catch (e) {
              const code = (e as { responseCode?: number }).responseCode
              // 5xx = rejected for good (bad address, bad login); anything else (network, 4xx) is worth retrying
              return { ok: false, error: `SMTP: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), retryable: !(code && code >= 500) }
            }
          },
        }
      })()
    : null

/** SendGrid transactional email. */
const sendgrid: Provider | null =
  process.env.SENDGRID_API_KEY && process.env.MAIL_FROM
    ? {
        name: 'sendgrid',
        async send(m) {
          const { status } = await post('https://api.sendgrid.com/v3/mail/send', {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ personalizations: [{ to: [{ email: m.to }] }], from: { email: process.env.MAIL_FROM }, subject: subjectOf(m), content: [{ type: 'text/plain', value: m.body }] }),
          })
          return status < 300 ? { ok: true } : { ok: false, error: `SendGrid HTTP ${status}`, retryable: status >= 500 || status === 429 }
        },
      }
    : null

/** The provider for a channel, or null when that channel is not configured (message stays queued). */
// E-mail: an SMTP mailbox when configured, otherwise SendGrid.
const email = smtp ?? sendgrid
export const providerFor = (channel: Channel): Provider | null => ({ whatsapp, sms, email })[channel]

/** Which channel fee reminders use: FEE_REMINDER_CHANNEL, default sms. */
export const reminderChannel = (): Channel => {
  const c = process.env.FEE_REMINDER_CHANNEL
  return c === 'whatsapp' || c === 'email' ? c : 'sms'
}
