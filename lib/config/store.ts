// Settings saved from the panel (Settings → E-mail, WhatsApp & SMS, Reminders, Scheduled jobs), read by the server.
// Each key has defaults; e-mail, WhatsApp and SMS fall back to the server's environment variables when nothing is
// saved here, so an existing setup keeps working. Values are cached for 30 seconds (and dropped on save).
// A failed read is never taken for "nothing saved": the last good value is kept (or the error is raised), and it is
// not cached, so a short database hiccup cannot make a configured mail server look missing.
import { sql } from 'drizzle-orm'
import { log } from '@/lib/log'
import { seal, unseal } from '@/lib/secret-box'
import { withSystem, type Actor } from '@/lib/db/withTenant'
import { can } from '@/lib/auth/permissions'
import type { WaEventKey, WaMessageKey } from '@/lib/notify/whatsapp'

export type Channel = 'whatsapp' | 'sms' | 'email'

export type EmailConfig = { enabled: boolean; host: string; port: number; security: 'ssl' | 'starttls' | 'none'; user: string; fromName: string; fromAddress: string; replyTo: string; alertEmail: string }
export type EmailSecrets = { password?: string }
/** `aisensy`: AiSensy API campaigns (lib/notify/whatsapp.ts names them). `meta`: the WhatsApp Cloud API directly. */
export type WhatsAppConfig = {
  enabled: boolean; provider: 'aisensy' | 'meta'; countryCode: string
  /** AiSensy campaign names that differ from the ones in lib/notify/whatsapp.ts, by message. */
  campaigns: Partial<Record<WaMessageKey, string>>
  /** Event messages switched off in Settings (fee reminders follow Settings → Reminders). */
  off: WaEventKey[]
  phoneNumberId: string; businessAccountId: string; apiVersion: string; reminderTemplate: string; language: string
}
export type WhatsAppSecrets = { token?: string; apiKey?: string }
export type SmsConfig = { enabled: boolean; provider: 'msg91'; templateId: string; senderId: string; countryCode: string }
export type SmsSecrets = { authKey?: string }
export type RemindersConfig = {
  channels: Channel[]
  /** Days before the due date a reminder goes out, e.g. [2]. */
  daysBefore: number[]
  onDueDay: boolean
  /** Days after the due date a reminder goes out again, e.g. [3, 7, 15]. */
  overdueDays: number[]
  texts: { soon: string; today: string; overdue: string }
}
/** Maintenance mode (head office): everyone but head office sees the maintenance page; certificate checks keep working. */
export type MaintenanceConfig = { on: boolean; message: string; until: string | null; startedAt: string | null; startedBy: string | null }
/** B2B partners: the commission % they earn on what their students pay (a partner may have their own). */
export type B2bConfig = { defaultPct: number }
/** Campus Connect: how many college activities can run on one day. */
export type CampusConfig = { dailyCapacity: number }
export type JobKey = 'reminders' | 'reconcile' | 'purge' | 'escalations'
export type JobsConfig = Record<JobKey, { enabled: boolean; time: string }> & { scheduler: 'panel' | 'external' }

export type ConfigMap = {
  email: { config: EmailConfig; secrets: EmailSecrets }
  whatsapp: { config: WhatsAppConfig; secrets: WhatsAppSecrets }
  sms: { config: SmsConfig; secrets: SmsSecrets }
  reminders: { config: RemindersConfig; secrets: Record<string, never> }
  jobs: { config: JobsConfig; secrets: Record<string, never> }
  maintenance: { config: MaintenanceConfig; secrets: Record<string, never> }
  b2b: { config: B2bConfig; secrets: Record<string, never> }
  campus: { config: CampusConfig; secrets: Record<string, never> }
}
export type ConfigKey = keyof ConfigMap

const env = process.env
export const DEFAULTS: { [K in ConfigKey]: ConfigMap[K]['config'] } = {
  email: {
    enabled: !!(env.EMAIL_USER && env.EMAIL_PASS), host: env.EMAIL_HOST ?? 'smtp.gmail.com', port: Number(env.EMAIL_PORT ?? 465),
    security: Number(env.EMAIL_PORT ?? 465) === 465 ? 'ssl' : 'starttls', user: env.EMAIL_USER ?? '', fromName: 'techcadd',
    fromAddress: env.MAIL_FROM ?? env.EMAIL_USER ?? '', replyTo: '', alertEmail: env.ALERT_EMAIL ?? '',
  },
  whatsapp: {
    enabled: !!env.AISENSY_API_KEY || !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID),
    provider: !env.AISENSY_API_KEY && env.WHATSAPP_TOKEN ? 'meta' : 'aisensy', countryCode: '91', campaigns: {}, off: [],
    phoneNumberId: env.WHATSAPP_PHONE_ID ?? '', businessAccountId: '', apiVersion: 'v20.0',
    reminderTemplate: env.WHATSAPP_TEMPLATE ?? 'fee_reminder', language: 'en',
  },
  sms: { enabled: !!(env.MSG91_AUTH_KEY && env.MSG91_TEMPLATE_ID), provider: 'msg91', templateId: env.MSG91_TEMPLATE_ID ?? '', senderId: '', countryCode: '91' },
  reminders: {
    channels: [env.FEE_REMINDER_CHANNEL === 'whatsapp' || env.FEE_REMINDER_CHANNEL === 'email' ? env.FEE_REMINDER_CHANNEL : 'sms'],
    daysBefore: [2], onDueDay: true, overdueDays: [3, 7, 15],
    texts: {
      soon: 'Dear {{first_name}}, your {{amount}} installment for {{reg_no}} is due on {{due_date}}. - techcadd {{branch}}',
      today: 'Dear {{first_name}}, your {{amount}} installment for {{reg_no}} is due today. Please pay at the office. - techcadd {{branch}}',
      overdue: 'Dear {{first_name}}, your {{amount}} installment for {{reg_no}} was due on {{due_date}} and is overdue. Please pay at the earliest. - techcadd {{branch}}',
    },
  },
  b2b: { defaultPct: 20 },
  campus: { dailyCapacity: 3 },
  maintenance: { on: false, message: 'The panel is being updated. It will be back shortly.', until: null, startedAt: null, startedBy: null },
  jobs: { scheduler: 'panel', reminders: { enabled: true, time: '09:00' }, reconcile: { enabled: true, time: '02:00' }, purge: { enabled: true, time: '03:00' }, escalations: { enabled: true, time: '10:00' } },
}
const ENV_SECRETS: { [K in ConfigKey]: ConfigMap[K]['secrets'] } = {
  email: env.EMAIL_PASS ? { password: env.EMAIL_PASS } : {},
  whatsapp: { ...(env.WHATSAPP_TOKEN ? { token: env.WHATSAPP_TOKEN } : {}), ...(env.AISENSY_API_KEY ? { apiKey: env.AISENSY_API_KEY } : {}) },
  sms: env.MSG91_AUTH_KEY ? { authKey: env.MSG91_AUTH_KEY } : {},
  reminders: {}, jobs: {}, maintenance: {}, b2b: {}, campus: {},
}

export type Loaded<K extends ConfigKey> = ConfigMap[K] & { saved: boolean; updatedAt: string | null }
const cache = new Map<ConfigKey, { at: number; value: Loaded<ConfigKey> }>()

type ConfigRow = { config: Record<string, unknown>; secrets: string | null; updated_at: string }
const readRow = async (key: string) => (await withSystem(async (tx) => (await tx.execute<ConfigRow>(sql`
  select config, secrets, updated_at::text from app_config where key = ${key}`)).rows))[0] as ConfigRow | undefined

/** The saved row; on a database error the last good value is used (logged), or the error is raised when there is none. */
async function readOrStale<T>(key: string, stale: T | undefined, build: (row: ConfigRow | undefined) => T): Promise<{ value: T; fresh: boolean }> {
  try {
    return { value: build(await readRow(key)), fresh: true }
  } catch (e) {
    log.warn('config_read_failed', { key, stale: stale !== undefined, error: e instanceof Error ? e.message : String(e) })
    if (stale !== undefined) return { value: stale, fresh: false }
    throw e
  }
}

/** A setting as the server uses it: saved values over defaults (and over the environment for the channels). */
export async function getConfig<K extends ConfigKey>(key: K): Promise<Loaded<K>> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 30_000) return hit.value as Loaded<K>
  const { value, fresh } = await readOrStale(key, hit?.value as Loaded<K> | undefined, (row) => ({
    config: { ...DEFAULTS[key], ...(row?.config ?? {}) },
    secrets: row ? (unseal(row.secrets) ?? {}) : ENV_SECRETS[key],
    saved: !!row, updatedAt: row?.updated_at ?? null,
  }) as Loaded<K>)
  if (fresh) cache.set(key, { at: Date.now(), value: value as Loaded<ConfigKey> })
  return value
}

/** Saves a setting. Secrets left empty keep what was saved before (or what the environment had). */
export async function saveConfig<K extends ConfigKey>(key: K, config: ConfigMap[K]['config'], secrets: Partial<ConfigMap[K]['secrets']>, userId: string) {
  const cur = await getConfig(key)
  cache.delete(key)
  const merged = { ...cur.secrets } as Record<string, unknown>
  for (const [k, v] of Object.entries(secrets)) if (typeof v === 'string' && v.trim()) merged[k] = v.trim()
  await withSystem((tx) => tx.execute(sql`
    insert into app_config (key, config, secrets, updated_by, updated_at) values (${key}, ${JSON.stringify(config)}::jsonb, ${seal(merged)}, ${userId}, now())
    on conflict (key) do update set config = excluded.config, secrets = excluded.secrets, updated_by = excluded.updated_by, updated_at = now()`))
  cache.delete(key)
}

export const dropConfigCache = () => { cache.clear(); branchCache.clear() }

// ---- A branch's own mail server. Saved as app_config `email@<branch id>`; mail sent for that branch (student logins,
// reminders, staff logins) goes out from it. A branch that has none set up uses the central one above.
const branchKey = (branchId: string) => `email@${branchId}`
const BRANCH_EMAIL: EmailConfig = { enabled: false, host: '', port: 465, security: 'ssl', user: '', fromName: '', fromAddress: '', replyTo: '', alertEmail: '' }
export type BranchEmail = { config: EmailConfig; secrets: EmailSecrets; saved: boolean; updatedAt: string | null }
const branchCache = new Map<string, { at: number; value: BranchEmail }>()

export async function getBranchEmail(branchId: string): Promise<BranchEmail> {
  const hit = branchCache.get(branchId)
  if (hit && Date.now() - hit.at < 30_000) return hit.value
  const { value, fresh } = await readOrStale(branchKey(branchId), hit?.value, (row): BranchEmail => (
    { config: { ...BRANCH_EMAIL, ...(row?.config ?? {}) } as EmailConfig, secrets: row ? (unseal(row.secrets) ?? {}) : {}, saved: !!row, updatedAt: row?.updated_at ?? null }))
  if (fresh) branchCache.set(branchId, { at: Date.now(), value })
  return value
}

/** Who sets a branch's mail server: its branch manager (not one shared in for their own work only), or head office while working in that branch. */
export const canManageBranchEmail = (a: Actor) => !!a.branchId && !a.ownOnly && can(a, 'update', 'branchmail')

/**
 * A branch works only once its own mail server is set up: until then its staff cannot add or change anything (head
 * office is never held). The message to show, or null when the actor may go ahead. BRANCH_EMAIL_OPTIONAL=1 (test runs)
 * switches this off.
 */
export async function needsBranchEmail(a: Actor): Promise<boolean> {
  // students are never held: their portal (tickets, certificate requests) is not the branch's work
  if (process.env.BRANCH_EMAIL_OPTIONAL === '1' || a.role === 'super_admin' || a.role === 'student' || !a.branchId) return false
  // the setting could not be read at all: let the work go on rather than lock the branch over a database hiccup
  const e = await getBranchEmail(a.branchId).catch(() => null)
  return !!e && !branchEmailReady(e)
}
export async function branchEmailBlock(a: Actor): Promise<string | null> {
  if (!(await needsBranchEmail(a))) return null
  return canManageBranchEmail(a)
    ? 'Set up the branch e-mail first: Settings → Branch e-mail. Nothing can be added or changed until then.'
    : 'Set up the branch e-mail first: ask your branch manager to set it up (Settings → Branch e-mail). Nothing can be added or changed until then.'
}

/** Set up = switched on, with a server, a login and a password. */
export const branchEmailReady = (e: BranchEmail) => !!(e.config.enabled && e.config.host && e.config.user && e.secrets.password)

/** Saves a branch's mail server. An empty password keeps the one saved before. */
export async function saveBranchEmail(branchId: string, config: EmailConfig, password: string | null, userId: string) {
  const cur = await getBranchEmail(branchId)
  const secrets = password?.trim() ? { password: password.trim() } : cur.secrets
  await withSystem((tx) => tx.execute(sql`
    insert into app_config (key, config, secrets, updated_by, updated_at) values (${branchKey(branchId)}, ${JSON.stringify(config)}::jsonb, ${seal(secrets)}, ${userId}, now())
    on conflict (key) do update set config = excluded.config, secrets = excluded.secrets, updated_by = excluded.updated_by, updated_at = now()`))
  branchCache.delete(branchId)
}
