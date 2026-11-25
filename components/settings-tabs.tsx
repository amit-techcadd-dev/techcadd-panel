'use client'
import { saveMaintenanceAction } from '@/app/maintenance-actions'
import { resetHrDataAction } from '@/app/hr-attendance-actions'
import { saveB2bDefaultPctAction } from '@/app/b2b-actions'
// Settings, one topic per tab: Business rules · Certificates · Branch e-mail (the branch's own mail server) · Branch
// WhatsApp & SMS (its own accounts) · Branch channels (head office: central or the branch's own, per channel) · E-mail · WhatsApp & SMS · WhatsApp campaigns (Bulk WhatsApp) · Reminders · Scheduled jobs ·
// Integrations (webhooks for n8n / Zapier / Make) · API access (keys for Power BI, Excel, n8n). The tab sits in the
// address (?tab=). Head office only, except Business rules and Certificates. Your own password is under My account.
import { useEffect, useState, useTransition } from 'react'

import { BadgeCheck, BellRing, Building2, Check, Clock3, Copy, KeyRound, Mail, Megaphone, MessageCircle, Plug, Plus, Send, SlidersHorizontal, Smartphone, Trash2, Webhook, X, Wrench, Power, Handshake, RotateCcw } from 'lucide-react'
import {
  createApiKeyAction, createWebhookAction, deleteWebhookAction, revokeApiKeyAction, runJobNowAction, saveBranchEmailAction, saveEmailSettingsAction, saveJobsAction, saveRemindersAction,
  saveSmsSettingsAction, saveWhatsappSettingsAction, testBranchEmailAction, testEmailAction, testMessageAction, testWebhookAction, updateRuleAction, updateWebhookAction, webhookDeliveriesAction, webhookSecretAction,
  saveBranchChannelsAction, saveBranchSmsAction, saveBranchWhatsappAction, testBranchMessageAction,
} from '@/app/actions'
import { IntegrationsPanel } from '@/components/integrations-panel'
import { WaCampaignsTab } from '@/components/wa-campaigns'
import type { CampaignRow } from '@/modules/notifications/broadcasts'
import { Err, Modal } from '@/components/modal'
import { useNotify } from '@/components/panel-shell'
import type { BranchChannels, Channel, ChannelSource, EmailConfig, JobsConfig, RemindersConfig, SmsConfig, WhatsAppConfig, MaintenanceConfig } from '@/lib/config/store'
import { WA_EVENT_KEYS, WA_KEYS, WA_MESSAGES } from '@/lib/notify/whatsapp'
import { DIAL_CODES } from '@/lib/countries'
import type { ApiKeyRow } from '@/modules/integrations/api'
import type { DeliveryRow, WebhookRow } from '@/modules/integrations/webhooks'
import type { IntegrationsData } from '@/modules/reports/integrations'
import type { RuleRow } from '@/modules/settings/service'
import { PasswordInput } from '@/components/password-input'
import { useNavRouter } from '@/components/nav-progress'

export type SettingsData = {
  rules: RuleRow[]; canEdit: boolean; integrations: IntegrationsData | null
  /** The acting branch's own mail server, for whoever may set it (branch manager, or head office inside a branch). */
  /** head office with the tick: maintenance mode */
  maintenance: null | MaintenanceConfig
  /** whoever sets the B2B commission */
  b2b: null | { defaultPct: number }
  branchEmail: null | { branchName: string; source: ChannelSource; config: EmailConfig; hasPassword: boolean; saved: boolean; updatedAt: string | null }
  /** The acting branch's own WhatsApp / SMS, each for whoever holds its tick (null: no tick). */
  branchMessaging: null | {
    branchName: string
    whatsapp: null | { source: ChannelSource; config: WhatsAppConfig; hasToken: boolean; hasApiKey: boolean; saved: boolean; updatedAt: string | null }
    sms: null | { source: ChannelSource; config: SmsConfig; hasAuthKey: boolean; saved: boolean; updatedAt: string | null }
  }
  /** Head office with “Branch channels”: each branch, central or its own per channel, and whether its own is set up. */
  branchChannels: null | { id: string; name: string; code: string; channels: BranchChannels; ready: Record<Channel, boolean> }[]
  admin: null | {
    email: { config: EmailConfig; hasPassword: boolean; saved: boolean; updatedAt: string | null }
    whatsapp: { config: WhatsAppConfig; hasToken: boolean; hasApiKey: boolean; saved: boolean; updatedAt: string | null }
    sms: { config: SmsConfig; hasAuthKey: boolean; saved: boolean; updatedAt: string | null }
    campaigns: CampaignRow[]
    reminders: RemindersConfig
    jobs: JobsConfig
    jobInfo: Record<string, { label: string; what: string }>
    runs: { id: string; job: string; startedAt: string; finishedAt: string | null; ok: boolean | null; error: string | null; summary: Record<string, unknown> | null }[]
    cronSecretSet: boolean
    webhooks: WebhookRow[]
    events: { key: string; label: string; what: string }[]
    keys: ApiKeyRow[]
    datasets: { key: string; label: string; what: string; dateField: string; fields: { key: string; about: string }[] }[]
    branches: { id: string; name: string; code: string }[]
    origin: string
  }
}

const TABS = [
  { key: 'rules', label: 'Business rules', icon: SlidersHorizontal, admin: false },
  { key: 'certificates', label: 'Certificates', icon: BadgeCheck, admin: false },
  { key: 'branch-email', label: 'Branch e-mail', icon: Mail, admin: false },
  { key: 'branch-messaging', label: 'Branch WhatsApp & SMS', icon: MessageCircle, admin: false },
  { key: 'channels', label: 'Branch channels', icon: Building2, admin: false },
  { key: 'email', label: 'E-mail', icon: Mail, admin: true },
  { key: 'messaging', label: 'WhatsApp & SMS', icon: MessageCircle, admin: true },
  { key: 'campaigns', label: 'WhatsApp campaigns', icon: Megaphone, admin: true },
  { key: 'reminders', label: 'Reminders', icon: BellRing, admin: true },
  { key: 'jobs', label: 'Scheduled jobs', icon: Clock3, admin: true },
  { key: 'integrations', label: 'Integrations', icon: Plug, admin: true },
  { key: 'api', label: 'API access', icon: KeyRound, admin: true },
  { key: 'b2b', label: 'B2B commission', icon: Handshake, admin: false },
  { key: 'maintenance', label: 'Maintenance', icon: Wrench, admin: false },
  { key: 'reset', label: 'Reset HR data', icon: RotateCcw, admin: true },
] as const
type TabKey = (typeof TABS)[number]['key']

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '—')
const Badge = ({ tone, children }: { tone: 'green' | 'slate' | 'amber' | 'red' | 'blue'; children: React.ReactNode }) => <span className={`status-badge status-${tone}`}><span className="status-dot" />{children}</span>

// the country a 10-digit mobile number belongs to: its dialling code goes in front (lib/countries.ts)
function CountrySelect({ value, set }: { value: string; set: (v: string) => void }) {
  const v = value?.replace(/\D/g, '') || '91'
  return (
    <select value={v} onChange={(e) => set(e.target.value)}>
      {!DIAL_CODES.some((c) => c.code === v) && <option value={v}>+{v}</option>}
      {DIAL_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
    </select>
  )
}

function Toggle({ label, value, set, hint }: { label: string; value: boolean; set: (v: boolean) => void; hint?: string }) {
  return (
    <div className="set-toggle">
      <button type="button" role="switch" aria-checked={value} className={value ? 'on' : ''} onClick={() => set(!value)} aria-label={label}><span /></button>
      <div><strong>{label}</strong>{hint && <small>{hint}</small>}</div>
    </div>
  )
}

function CopyText({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <span className="set-copy">
      <code>{text}</code>
      <button type="button" className="filter-button icon-only" title={label ?? 'Copy'} aria-label={label ?? 'Copy'} onClick={() => { void navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500) }}>{done ? <Check size={14} /> : <Copy size={14} />}</button>
    </span>
  )
}

function Section({ title, about, children, actions }: { title: string; about?: React.ReactNode; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="panel set-card">
      <div className="set-card-head"><div><h2>{title}</h2>{about && <p>{about}</p>}</div>{actions && <div className="row-actions">{actions}</div>}</div>
      {children}
    </div>
  )
}

export function SettingsTabs({ tab, data, signatures }: { tab: string; data: SettingsData; signatures: React.ReactNode }) {
  const tabs = TABS.filter((t) => (!t.admin || data.admin) && (t.key !== 'certificates' || signatures) && (t.key !== 'branch-email' || data.branchEmail) && (t.key !== 'branch-messaging' || data.branchMessaging) && (t.key !== 'channels' || data.branchChannels) && (t.key !== 'maintenance' || data.maintenance) && (t.key !== 'b2b' || data.b2b))
  const [current, setCurrent] = useState<TabKey>((tabs.find((t) => t.key === tab)?.key ?? 'rules') as TabKey)
  const go = (k: TabKey) => {
    setCurrent(k)
    try { const u = new URL(window.location.href); u.searchParams.set('tab', k); window.history.replaceState(null, '', u) } catch { /* ignore */ }
  }
  const active = TABS.find((t) => t.key === current)!
  return (
    <section className="page-container set-page">
      <div className="page-heading"><div><p className="eyebrow">Administration / Settings</p><h1>Settings</h1><p className="subheading">How the panel works for every branch. Pick a topic below. Your own password and profile are under My account.</p></div></div>
      <div className="set-tabs" role="tablist" aria-label="Settings">
        {tabs.map((t) => <button key={t.key} type="button" role="tab" aria-selected={current === t.key} className={current === t.key ? 'on' : ''} onClick={() => go(t.key)}><t.icon size={15} /> {t.label}</button>)}
      </div>
      <div className="set-body" aria-label={active.label}>
        {current === 'rules' && <RulesTab rules={data.rules} canEdit={data.canEdit} />}
        {current === 'certificates' && signatures}
        {current === 'branch-email' && data.branchEmail && (data.branchEmail.source === 'central'
          ? <CentralNote channel="email" branch={data.branchEmail.branchName} />
          : <EmailTab key={`branch-${data.branchEmail.branchName}`} d={data.branchEmail} branch={data.branchEmail.branchName} />)}
        {current === 'branch-messaging' && data.branchMessaging && <BranchMessagingTab d={data.branchMessaging} />}
        {current === 'channels' && data.branchChannels && <BranchChannelsTab rows={data.branchChannels} />}
        {current === 'email' && data.admin && <EmailTab key="central" d={data.admin.email} />}
        {current === 'messaging' && data.admin && <MessagingTab wa={data.admin.whatsapp} sms={data.admin.sms} />}
        {current === 'campaigns' && data.admin && <WaCampaignsTab list={data.admin.campaigns} whatsappOn={data.admin.whatsapp.config.enabled} />}
        {current === 'reminders' && data.admin && <RemindersTab cfg={data.admin.reminders} ready={{ email: data.admin.email.config.enabled, whatsapp: data.admin.whatsapp.config.enabled, sms: data.admin.sms.config.enabled }} goJobs={() => go('jobs')} goChannels={() => go('messaging')} />}
        {current === 'reset' && data.admin && <ResetHrTab branches={data.admin.branches} />}
        {current === 'jobs' && data.admin && <JobsTab cfg={data.admin.jobs} info={data.admin.jobInfo} runs={data.admin.runs} cronSecretSet={data.admin.cronSecretSet} origin={data.admin.origin} />}
        {current === 'integrations' && data.admin && <IntegrationsTab status={data.integrations} hooks={data.admin.webhooks} events={data.admin.events} />}
        {current === 'maintenance' && data.maintenance && <MaintenanceTab cfg={data.maintenance} />}
        {current === 'b2b' && data.b2b && <B2bTab pct={data.b2b.defaultPct} />}
        {current === 'api' && data.admin && <ApiTab keys={data.admin.keys} datasets={data.admin.datasets} branches={data.admin.branches} origin={data.admin.origin} />}
      </div>
    </section>
  )
}

// ---- Business rules

function RulesTab({ rules, canEdit }: { rules: RuleRow[]; canEdit: boolean }) {
  const notify = useNotify()
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(rules.map((r) => [r.key, String(r.value)])))
  const [pending, start] = useTransition()
  return (
    <Section title="Business rules" about="These apply to every branch. The panel reads them each time, so a change here takes effect at once.">
      <div className="set-rules">
        {rules.map((r) => (
          <div key={r.key} className="set-rule">
            <div><strong>{r.label}</strong><small>Allowed: {r.min} to {r.max}</small></div>
            <div className="row-actions">
              <input type="number" min={r.min} max={r.max} disabled={!canEdit} value={vals[r.key]} onChange={(e) => setVals((v) => ({ ...v, [r.key]: e.target.value }))} aria-label={r.label} />
              {canEdit && String(r.value) !== vals[r.key] && <button className="button primary small" disabled={pending} onClick={() => start(async () => { const res = await updateRuleAction(r.key, Number(vals[r.key])); notify(res.ok ? 'Rule updated' : res.error) })}>Save</button>}
            </div>
          </div>
        ))}
      </div>
      {!canEdit && <p className="section-hint" style={{ margin: '10px 0 0' }}>Only head office changes these.</p>}
    </Section>
  )
}

// ---- E-mail

const PRESETS: { name: string; host: string; port: number; security: EmailConfig['security']; note: string }[] = [
  { name: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: 465, security: 'ssl', note: 'Use a Google “app password” (Google account → Security → 2-Step Verification → App passwords), not the normal password.' },
  { name: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, security: 'starttls', note: 'SMTP sending must be allowed for the mailbox in Microsoft 365 admin.' },
  { name: 'Zoho Mail (India)', host: 'smtp.zoho.in', port: 465, security: 'ssl', note: 'Use an app-specific password if two-factor sign-in is on.' },
  { name: 'Hostinger', host: 'smtp.hostinger.com', port: 465, security: 'ssl', note: 'The full mailbox address is the login.' },
  { name: 'GoDaddy Professional Email (Titan)', host: 'smtp.titan.email', port: 465, security: 'ssl', note: 'The full mailbox address is the login, with the mailbox’s own password (the one that signs in at mail.titan.email).' },
  { name: 'GoDaddy Workspace Email (older)', host: 'smtpout.secureserver.net', port: 465, security: 'ssl', note: 'Only for the older GoDaddy Workspace Email. Professional Email (Titan): use the Titan preset. Microsoft 365 from GoDaddy: use Outlook / Microsoft 365.' },
]

/** The central mail server, or (with `branch`) that branch's own: then its students' and staff's mail goes out from it. */
function EmailTab({ d, branch }: { d: NonNullable<SettingsData['admin']>['email']; branch?: string }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [c, setC] = useState<EmailConfig>(d.config)
  const [password, setPassword] = useState('')
  const [to, setTo] = useState(d.config.alertEmail || '')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const set = (p: Partial<EmailConfig>) => setC({ ...c, ...p })
  const save = () => start(async () => { setError(''); const r = await (branch ? saveBranchEmailAction : saveEmailSettingsAction)(c, password || null); if (!r.ok) return setError(r.error); setPassword(''); notify('E-mail settings saved'); router.refresh() })
  const test = () => start(async () => { setError(''); const r = await (branch ? testBranchEmailAction : testEmailAction)(to); if (!r.ok) return setError(r.error); notify(`Test e-mail sent to ${to} (${r.data})`) })
  const source = d.saved ? `Saved here ${when(d.updatedAt)}` : branch ? 'Not set up yet: this branch’s mail goes out from the central (head office) mail server' : c.enabled ? 'Taken from the server settings (environment)' : 'Not set up'
  return (
    <>
      <Section title={branch ? `Branch e-mail — ${branch}` : 'E-mail (outgoing mail server)'}
        about={branch
          ? 'This branch’s own mailbox. Once it is on, mail for this branch — student and staff logins, fee reminders — goes out from it instead of the central one. Sign-in codes and “forgot password” links still come from head office.'
          : 'Used for staff and student logins, “forgot password” links, sign-in codes, alerts and (when chosen) fee reminders. A branch that sets up its own mailbox (Settings → Branch e-mail) sends its mail from that instead.'}
        actions={<>{c.enabled && (d.hasPassword || password) ? <Badge tone="green">On</Badge> : <Badge tone="slate">Off</Badge>}</>}>
        <p className="section-hint" style={{ margin: '0 0 12px' }}>{source}.</p>
        <Toggle label={branch ? 'Send this branch’s e-mail from this mailbox' : 'Send e-mail'} value={c.enabled} set={(v) => set({ enabled: v })} hint={branch ? 'Off: the central mail server is used instead.' : 'Off: nothing is e-mailed (logins then show on screen once instead).'} />
        <div className="set-presets"><span>Quick fill:</span>{PRESETS.map((p) => <button key={p.name} type="button" className="filter-button" onClick={() => { set({ host: p.host, port: p.port, security: p.security }); notify(p.note) }}>{p.name}</button>)}</div>
        <div className="wl-form">
          <label>Mail server (SMTP host)<input value={c.host} onChange={(e) => set({ host: e.target.value })} placeholder="smtp.gmail.com" /></label>
          <label>Port<input type="number" value={c.port} onChange={(e) => set({ port: Number(e.target.value) })} /></label>
          <label>Security<select value={c.security} onChange={(e) => set({ security: e.target.value as EmailConfig['security'] })}><option value="ssl">SSL/TLS (usually port 465)</option><option value="starttls">STARTTLS (usually port 587)</option><option value="none">None (not recommended)</option></select></label>
          <label>Login (username)<input value={c.user} onChange={(e) => set({ user: e.target.value })} placeholder="office@techcadd.com" autoComplete="off" /></label>
          <label className="wide">Password{d.hasPassword && <span className="set-saved"> · saved — leave empty to keep it</span>}<PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder={d.hasPassword ? '••••••••••' : 'The mailbox or app password'} autoComplete="new-password" /></label>
          <label>Sender name<input value={c.fromName} onChange={(e) => set({ fromName: e.target.value })} placeholder={branch ? `techcadd ${branch}` : 'techcadd'} /></label>
          <label>Sender address<input value={c.fromAddress} onChange={(e) => set({ fromAddress: e.target.value })} placeholder="Same as the login if empty" /></label>
          <label>Reply-to (optional)<input value={c.replyTo} onChange={(e) => set({ replyTo: e.target.value })} placeholder="admissions@techcadd.com" /></label>
          {!branch && <label>Alert e-mail (optional)<input value={c.alertEmail} onChange={(e) => set({ alertEmail: e.target.value })} placeholder="Gets an e-mail when a daily job fails" /></label>}
        </div>
        {!branch && (
          <label className="full-label" style={{ marginTop: 12 }}>Escalation e-mails (head office)
            <ListBox value={c.escalationEmails ?? []} onChange={(v) => set({ escalationEmails: v })} placeholder={'One e-mail per line, e.g.\ndirector@techcadd.com\naccounts@techcadd.com'} />
            <small className="reg-note">Every super admin already gets these; each address here gets them too: a branch sends a syllabus change for approval, a ticket is escalated to head office, and the daily mail of overdue leads and fees that reached head office.</small>
          </label>
        )}
        {!branch && (
          <label className="full-label" style={{ marginTop: 12 }}>Daily report e-mails (head office)
            <ListBox value={c.reportEmails ?? []} onChange={(v) => set({ reportEmails: v })} placeholder={'One e-mail per line, e.g.\ndirector@techcadd.com\naccounts@techcadd.com'} />
            <small className="reg-note">Every morning (Settings → Scheduled jobs → Daily money report, 10:00 by default) each address gets yesterday’s total collection, expenses and net, branch-wise and by mode of payment.</small>
          </label>
        )}
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button primary" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save e-mail settings'}</button></div>
      </Section>
      <Section title="Send a test e-mail" about="Save first, then send a test to check the server, login and sender address work.">
        <div className="set-inline"><input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@example.com" aria-label="Test e-mail address" /><button type="button" className="button secondary" disabled={pending || !to} onClick={test}><Send size={14} /> Send test</button></div>
      </Section>
    </>
  )
}

// ---- WhatsApp & SMS

type WaData = NonNullable<SettingsData['admin']>['whatsapp']
type SmsData = NonNullable<SettingsData['admin']>['sms']

function MessagingTab({ wa, sms }: { wa: WaData; sms: SmsData }) {
  return <><WhatsAppSection wa={wa} /><SmsSection sms={sms} /></>
}

/** Head office's WhatsApp, or (with `branch`) that branch's own account: then the branch's messages go out from it. */
function WhatsAppSection({ wa, branch }: { wa: WaData; branch?: string }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [w, setW] = useState<WhatsAppConfig>(wa.config)
  const [token, setToken] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [waTo, setWaTo] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const saveWa = () => start(async () => {
    const secrets = { token: token || null, apiKey: apiKey || null }
    const r = branch ? await saveBranchWhatsappAction(w, secrets) : await saveWhatsappSettingsAction(w, secrets)
    setError(r.ok ? '' : r.error)
    if (r.ok) { setToken(''); setApiKey(''); notify(r.data === true ? 'WhatsApp is on: fee reminders now go on WhatsApp too' : 'WhatsApp settings saved'); router.refresh() }
  })
  const test = (to: string) => start(async () => { const r = await (branch ? testBranchMessageAction : testMessageAction)('whatsapp', to); if (!r.ok) return setError(r.error); notify(`Test sent to ${to} (${r.data})`) })
  const aisensy = w.provider !== 'meta'
  const waOn = w.enabled && (aisensy ? wa.hasApiKey || !!apiKey : !!w.phoneNumberId && (wa.hasToken || !!token))
  return (
    <>
      <Section title={branch ? `Branch WhatsApp — ${branch}` : 'WhatsApp'}
        about={branch
          ? `This branch’s own WhatsApp account (head office put the branch on its own WhatsApp). Fee reminders, event messages and bulk WhatsApp for ${branch} go out from it — never from head office’s. Until it is switched on, they wait in the queue and event messages are not made.`
          : 'Sends fee reminders, and a message on a new lead or call, a visit, a registration and an issued certificate. Until it is switched on, fee reminders wait in the queue and event messages are not made. A branch head office puts on its own WhatsApp (Settings → Branch channels) uses its own account instead.'}
        actions={waOn ? <Badge tone="green">On</Badge> : <Badge tone="slate">Off</Badge>}>
        {branch && <p className="section-hint" style={{ margin: '0 0 12px' }}>{wa.saved ? `Saved here ${when(wa.updatedAt)}` : 'Not set up yet'}.</p>}
        <Toggle label={branch ? 'Send this branch’s WhatsApp from this account' : 'Send on WhatsApp'} value={w.enabled} set={(v) => setW({ ...w, enabled: v })} />
        <div className="wl-form">
          <label>Sent through<select value={w.provider} onChange={(e) => setW({ ...w, provider: e.target.value as WhatsAppConfig['provider'] })}>
            <option value="aisensy">AiSensy (API campaigns)</option><option value="meta">Meta WhatsApp Cloud API (direct)</option>
          </select></label>
          <label>Country of the mobile numbers<CountrySelect value={w.countryCode} set={(v) => setW({ ...w, countryCode: v })} /></label>
          {aisensy ? <>
            <label className="wide">AiSensy API key{wa.hasApiKey && <span className="set-saved"> · saved — leave empty to keep it</span>}<PasswordInput value={apiKey} onChange={(e) => { setApiKey(e.target.value); if (!wa.hasApiKey && e.target.value.trim()) setW({ ...w, enabled: true }) }} placeholder={wa.hasApiKey ? '••••••••••' : 'AiSensy → Developer → API Campaign Key'} autoComplete="new-password" /></label>
            {WA_KEYS.map((k) => <label key={k}>{WA_MESSAGES[k].label}: API campaign<input value={w.campaigns?.[k] ?? ''} onChange={(e) => setW({ ...w, campaigns: { ...w.campaigns, [k]: e.target.value.trim() } })} placeholder={WA_MESSAGES[k].campaign} /></label>)}
          </> : <>
            <label>Phone number ID<input value={w.phoneNumberId} onChange={(e) => setW({ ...w, phoneNumberId: e.target.value.trim() })} placeholder="e.g. 123456789012345" /></label>
            <label>WhatsApp Business account ID<input value={w.businessAccountId} onChange={(e) => setW({ ...w, businessAccountId: e.target.value.trim() })} placeholder="e.g. 102938475610293" /></label>
            <label className="wide">Access token{wa.hasToken && <span className="set-saved"> · saved — leave empty to keep it</span>}<PasswordInput value={token} onChange={(e) => setToken(e.target.value)} placeholder={wa.hasToken ? '••••••••••' : 'A permanent token of a System User'} autoComplete="new-password" /></label>
            <label>Fee reminder template name<input value={w.reminderTemplate} onChange={(e) => setW({ ...w, reminderTemplate: e.target.value.trim() })} placeholder="fee_reminder" /></label>
            <label>Template language<input value={w.language} onChange={(e) => setW({ ...w, language: e.target.value.trim() })} placeholder="en" /></label>
            <label>Graph API version<input value={w.apiVersion} onChange={(e) => setW({ ...w, apiVersion: e.target.value.trim() })} placeholder="v20.0" /></label>
          </>}
        </div>
        <div style={{ marginTop: 12 }}>
          <b>Messages on events</b>
          {branch && <p className="section-hint" style={{ margin: '4px 0 0' }}>A message head office has switched off stays off for every branch.</p>}
          {WA_EVENT_KEYS.map((k) => <Toggle key={k} label={WA_MESSAGES[k].label} hint={WA_MESSAGES[k].when} value={!w.off?.includes(k)}
            set={(v) => setW({ ...w, off: v ? (w.off ?? []).filter((x) => x !== k) : [...(w.off ?? []), k] })} />)}
        </div>
        {!branch && (
          <label className="full-label" style={{ marginTop: 12 }}>New lead alert numbers
            <ListBox value={w.leadAlertNumbers ?? []} onChange={(v) => setW({ ...w, leadAlertNumbers: v })} placeholder={'One mobile number per line, e.g.\n98xxxxxxxx\n97xxxxxxxx'} />
            <small className="reg-note">Every lead that comes from a website is sent to each of these numbers on WhatsApp (name, phone, course, location, branch and website), through the “{w.campaigns?.lead_alert || WA_MESSAGES.lead_alert.campaign}” campaign. Switch it off above with “{WA_MESSAGES.lead_alert.label}”.</small>
          </label>
        )}
        {!branch && (
          <label className="full-label" style={{ marginTop: 12 }}>Escalation numbers (head office)
            <ListBox value={w.escalationNumbers ?? []} onChange={(v) => setW({ ...w, escalationNumbers: v })} placeholder={'One mobile number per line, e.g.\n98xxxxxxxx\n97xxxxxxxx'} />
            <small className="reg-note">Each of these numbers gets a WhatsApp whenever something is escalated to head office: a branch sends a syllabus change for approval, a ticket is escalated to head office, and the daily summary of overdue leads and fees that reached head office. Sent through the “{w.campaigns?.head_office_alert || WA_MESSAGES.head_office_alert.campaign}” campaign (template “{WA_MESSAGES.head_office_alert.template.name}”: create it in AiSensy once). Switch it off above with “{WA_MESSAGES.head_office_alert.label}”.</small>
          </label>
        )}
        {!branch && (
          <label className="full-label" style={{ marginTop: 12 }}>Daily report numbers (head office)
            <ListBox value={w.reportNumbers ?? []} onChange={(v) => setW({ ...w, reportNumbers: v })} placeholder={'One mobile number per line, e.g.\n98xxxxxxxx\n97xxxxxxxx'} />
            <small className="reg-note">Every morning (Settings → Scheduled jobs → Daily money report) each number gets yesterday’s collection, expenses, net and the branch-wise collection on WhatsApp, through the “{w.campaigns?.daily_report || WA_MESSAGES.daily_report.campaign}” campaign (template “{WA_MESSAGES.daily_report.template.name}”: create it in AiSensy once). Switch it off above with “{WA_MESSAGES.daily_report.label}”.</small>
          </label>
        )}
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button primary" disabled={pending} onClick={saveWa}>Save WhatsApp settings</button></div>
        <div className="set-inline" style={{ marginTop: 10 }}><input value={waTo} onChange={(e) => setWaTo(e.target.value)} placeholder="Mobile number for a test, e.g. 98xxxxxxxx" aria-label="WhatsApp test number" /><button type="button" className="button secondary" disabled={pending || !waTo} onClick={() => test(waTo)}><Send size={14} /> Send test</button></div>
        {aisensy ? <details className="set-help"><summary>How to set it up in AiSensy</summary><ol>
          <li>In <b>AiSensy → Manage → Template Message</b>, create each template below exactly as shown (category, name, language <i>English</i>, body) and wait for it to be <b>Approved</b>.</li>
          <li>In <b>Campaigns → Launch → API campaign</b>, create a campaign with the name shown, choose its template and set it <b>Live</b>. The name must match the box above (empty = the name shown).</li>
          <li>In <b>Developer → API Campaign Key</b>, copy the key and paste it above. One key serves the whole AiSensy project: regenerating it stops every other system that uses the old one.</li>
          <li>Save, switch on, and send a test to your own number. The fee reminder wording is set in Settings → Reminders and fills its {'{{1}}'}.</li>
          {WA_KEYS.map((k) => { const m = WA_MESSAGES[k]; return <li key={k}><b>{m.label}</b> — campaign <code>{m.campaign}</code>, template <code>{m.template.name}</code> ({m.template.category}, English):<pre style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{m.template.body}</pre></li> })}
        </ol></details> : <details className="set-help"><summary>How to get these from Meta</summary><ol>
          <li>In <b>Meta Business Suite → WhatsApp Manager</b>, add and verify the institute’s phone number.</li>
          <li>In <b>developers.facebook.com → your app → WhatsApp → API Setup</b>, copy the <b>Phone number ID</b> and the <b>WhatsApp Business account ID</b>.</li>
          <li>In <b>Business Settings → Users → System users</b>, add a system user with the <i>whatsapp_business_messaging</i> permission and generate a <b>permanent token</b>. Paste it as the access token.</li>
          <li>In <b>WhatsApp Manager → Message templates</b>, create a <i>Utility</i> template whose body is one variable, e.g. <code>{'{{1}}'}</code>. The reminder text (Settings → Reminders) fills it. When it is approved, put its name above.</li>
          <li>Save, switch on, and send a test to your own number.</li>
        </ol></details>}
      </Section>
    </>
  )
}

/** Head office's SMS, or (with `branch`) that branch's own MSG91 account. */
function SmsSection({ sms, branch }: { sms: SmsData; branch?: string }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [s, setS] = useState<SmsConfig>(sms.config)
  const [authKey, setAuthKey] = useState('')
  const [smsTo, setSmsTo] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const saveSms = () => start(async () => { const r = await (branch ? saveBranchSmsAction : saveSmsSettingsAction)(s, authKey || null); setError(r.ok ? '' : r.error); if (r.ok) { setAuthKey(''); notify('SMS settings saved'); router.refresh() } })
  const test = (to: string) => start(async () => { const r = await (branch ? testBranchMessageAction : testMessageAction)('sms', to); if (!r.ok) return setError(r.error); notify(`Test sent to ${to} (${r.data})`) })
  const smsOn = s.enabled && !!s.templateId && (sms.hasAuthKey || !!authKey)
  return (
    <>
      <Section title={branch ? `Branch SMS (MSG91) — ${branch}` : 'SMS (MSG91)'}
        about={branch
          ? `This branch’s own MSG91 account (head office put the branch on its own SMS). Fee reminders by SMS for ${branch} go out from it — never from head office’s; until it is switched on they wait in the queue. Indian SMS needs a DLT-approved template.`
          : 'Sends fee reminders by SMS. Indian SMS needs a DLT-approved template. A branch head office puts on its own SMS (Settings → Branch channels) uses its own account instead.'}
        actions={smsOn ? <Badge tone="green">On</Badge> : <Badge tone="slate">Off</Badge>}>
        {branch && <p className="section-hint" style={{ margin: '0 0 12px' }}>{sms.saved ? `Saved here ${when(sms.updatedAt)}` : 'Not set up yet'}.</p>}
        <Toggle label={branch ? 'Send this branch’s SMS from this account' : 'Send by SMS'} value={s.enabled} set={(v) => setS({ ...s, enabled: v })} />
        <div className="wl-form">
          <label className="wide">MSG91 auth key{sms.hasAuthKey && <span className="set-saved"> · saved — leave empty to keep it</span>}<PasswordInput value={authKey} onChange={(e) => setAuthKey(e.target.value)} placeholder={sms.hasAuthKey ? '••••••••••' : 'MSG91 → API → Auth key'} autoComplete="new-password" /></label>
          <label>Flow template ID<input value={s.templateId} onChange={(e) => setS({ ...s, templateId: e.target.value.trim() })} placeholder="DLT-approved flow ID" /></label>
          <label>Sender ID (optional)<input value={s.senderId} onChange={(e) => setS({ ...s, senderId: e.target.value.trim().toUpperCase() })} placeholder="TCADD" /></label>
          <label>Country of the mobile numbers<CountrySelect value={s.countryCode} set={(v) => setS({ ...s, countryCode: v })} /></label>
        </div>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button primary" disabled={pending} onClick={saveSms}>Save SMS settings</button></div>
        <div className="set-inline" style={{ marginTop: 10 }}><input value={smsTo} onChange={(e) => setSmsTo(e.target.value)} placeholder="Mobile number for a test" aria-label="SMS test number" /><button type="button" className="button secondary" disabled={pending || !smsTo} onClick={() => test(smsTo)}><Send size={14} /> Send test</button></div>
      </Section>
    </>
  )
}

// ---- A branch's own channels (branch side) and head office's choice per branch

const CHANNEL_NAME: Record<Channel, string> = { email: 'e-mail', whatsapp: 'WhatsApp', sms: 'SMS' }

/** Shown instead of the branch's own form while head office has the branch on its central settings for that channel. */
function CentralNote({ channel, branch }: { channel: Channel; branch: string }) {
  return (
    <Section title={`Branch ${CHANNEL_NAME[channel]} — ${branch}`} actions={<Badge tone="blue">Head office’s</Badge>}>
      <p className="section-hint" style={{ margin: 0 }}>This branch uses head office’s {CHANNEL_NAME[channel]}: its {channel === 'email' ? 'mail goes' : 'messages go'} out through the central settings, so there is nothing to set up here. Head office can give the branch its own {CHANNEL_NAME[channel]} (Settings → Branch channels).</p>
    </Section>
  )
}

/** The branch's own WhatsApp and SMS: each form only where head office put that channel on the branch's own. */
function BranchMessagingTab({ d }: { d: NonNullable<SettingsData['branchMessaging']> }) {
  return (
    <>
      {d.whatsapp && (d.whatsapp.source === 'own'
        ? <WhatsAppSection key={`wa-${d.branchName}`} wa={{ ...d.whatsapp, config: d.whatsapp.saved ? d.whatsapp.config : { ...d.whatsapp.config, enabled: true } }} branch={d.branchName} />
        : <CentralNote channel="whatsapp" branch={d.branchName} />)}
      {d.sms && (d.sms.source === 'own'
        ? <SmsSection key={`sms-${d.branchName}`} sms={{ ...d.sms, config: d.sms.saved ? d.sms.config : { ...d.sms.config, enabled: true } }} branch={d.branchName} />
        : <CentralNote channel="sms" branch={d.branchName} />)}
    </>
  )
}

/** Head office: per branch and channel, “Same as head office” (central settings) or the branch's own server or account. */
function BranchChannelsTab({ rows }: { rows: NonNullable<SettingsData['branchChannels']> }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [list, setList] = useState(rows)
  const [pending, start] = useTransition()
  const flip = (id: string, ch: Channel, central: boolean) => start(async () => {
    const row = list.find((r) => r.id === id)!
    const channels: BranchChannels = { ...row.channels, [ch]: central ? 'central' : 'own' }
    const r = await saveBranchChannelsAction(id, channels)
    if (!r.ok) return notify(r.error)
    setList(list.map((x) => (x.id === id ? { ...x, channels } : x)))
    notify(`${row.name}: ${CHANNEL_NAME[ch]} ${central ? 'now goes through head office' : 'now goes out from the branch’s own'}`)
    router.refresh()
  })
  const cell = (r: (typeof list)[number], ch: Channel) => {
    const central = r.channels[ch] === 'central'
    return (
      <td key={ch}>
        <Toggle label="Same as head office" value={central} set={(v) => { if (!pending) flip(r.id, ch, v) }} />
        {central ? <Badge tone="blue">Head office’s</Badge> : r.ready[ch] ? <Badge tone="green">Own: set up</Badge> : <Badge tone="amber">Own: not set up</Badge>}
      </td>
    )
  }
  return (
    <Section title="Branch channels" about="For each branch and channel: “Same as head office” sends through the central settings (Settings → E-mail, WhatsApp & SMS). Off, the branch uses its own server or account, which its branch manager sets up (Settings → Branch e-mail / Branch WhatsApp & SMS).">
      <ul className="section-hint" style={{ margin: '0 0 12px', paddingLeft: 18 }}>
        <li>E-mail on the branch’s own: until its mail server is set up, the branch’s staff cannot add or change anything, and its mail goes out from head office’s server.</li>
        <li>WhatsApp or SMS on the branch’s own: until its account is set up, its messages wait in the queue (event WhatsApps are not made); they never go out from head office’s account.</li>
      </ul>
      <div className="table-scroll"><table>
        <thead><tr><th>Branch</th><th>E-mail</th><th>WhatsApp</th><th>SMS</th></tr></thead>
        <tbody>
          {list.map((r) => <tr key={r.id}><td><strong>{r.name}</strong><small>{r.code}</small></td>{(['email', 'whatsapp', 'sms'] as const).map((ch) => cell(r, ch))}</tr>)}
          {!list.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No active branch.</td></tr>}
        </tbody>
      </table></div>
    </Section>
  )
}

// ---- Reminders

const SAMPLE = { name: 'Aman Gill', first_name: 'Aman', amount: '₹5,000', due_date: '15 Nov 2026', reg_no: 'REG-2026-MOH-0042', branch: 'Mohali' }
const fillSample = (t: string) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => (SAMPLE as Record<string, string>)[k] ?? m)
const FILLINS = ['first_name', 'name', 'amount', 'due_date', 'reg_no', 'branch']
const CHANNELS = [
  { key: 'sms', label: 'SMS', icon: Smartphone, note: 'MSG91, DLT template' },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, note: 'AiSensy, approved template' },
  { key: 'email', label: 'E-mail', icon: Mail, note: 'Your mail server' },
] as const

/** Days as removable chips, with a small box to add one. */
function DayChips({ values, set, tone, unit }: { values: number[]; set: (v: number[]) => void; tone: 'soon' | 'late'; unit: string }) {
  const [draft, setDraft] = useState('')
  const add = () => { const n = Number(draft); if (Number.isInteger(n) && n > 0 && n <= 120 && !values.includes(n)) set([...values, n].sort((a, b) => a - b)); setDraft('') }
  return (
    <div className="rem-chips">
      {values.map((d) => <span key={d} className={`rem-chip ${tone}`}>{d} {d === 1 ? 'day' : 'days'} {unit}<button type="button" onClick={() => set(values.filter((x) => x !== d))} aria-label={`Remove ${d} days ${unit}`}><X size={12} /></button></span>)}
      <span className="rem-add"><input inputMode="numeric" value={draft} onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 3))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} placeholder="days" aria-label={`Add days ${unit}`} /><button type="button" onClick={add} disabled={!draft}><Plus size={13} /> Add</button></span>
    </div>
  )
}

function RemindersTab({ cfg, ready, goJobs, goChannels }: { cfg: RemindersConfig; ready: Record<string, boolean>; goJobs: () => void; goChannels: () => void }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [c, setC] = useState(cfg)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const dirty = JSON.stringify(c) !== JSON.stringify(cfg)
  const toggle = (ch: RemindersConfig['channels'][number]) => setC({ ...c, channels: c.channels.includes(ch) ? c.channels.filter((x) => x !== ch) : [...c.channels, ch] })
  const save = () => start(async () => { const r = await saveRemindersAction(c); if (!r.ok) return setError(r.error); setError(''); notify('Reminder settings saved'); router.refresh() })
  const steps = [
    ...[...c.daysBefore].sort((a, b) => b - a).map((d) => ({ key: `b${d}`, tone: 'soon', top: `${d} day${d === 1 ? '' : 's'}`, bottom: 'before' })),
    ...(c.onDueDay ? [{ key: 'due', tone: 'due', top: 'Due date', bottom: 'same day' }] : []),
    ...[...c.overdueDays].sort((a, b) => a - b).map((d) => ({ key: `a${d}`, tone: 'late', top: `${d} day${d === 1 ? '' : 's'}`, bottom: 'overdue' })),
  ]
  const notReady = c.channels.filter((ch) => !ready[ch])
  return (
    <div className="rem">
      <div className="panel rem-hero">
        <div className="rem-hero-icon"><BellRing size={22} /></div>
        <div>
          <h2>Fee reminders</h2>
          <p>Every installment that is coming up or overdue gets a reminder at each step below, once. They go out every day at the time set under <button type="button" className="link-button" onClick={goJobs}>Scheduled jobs</button>. Students on hold or discontinued get none.</p>
        </div>
        <div className="rem-hero-stat"><strong>{steps.length * Math.max(c.channels.length, 1)}</strong><span>message{steps.length * c.channels.length === 1 ? '' : 's'} per installment at most</span></div>
      </div>

      <div className="panel set-card">
        <div className="rem-step-head"><span className="rem-num">1</span><div><h2>Send by</h2><p>Tick one or more. A message goes on each ticked channel.</p></div></div>
        <div className="rem-channels">
          {CHANNELS.map((ch) => {
            const on = c.channels.includes(ch.key)
            return (
              <button key={ch.key} type="button" className={`rem-channel${on ? ' on' : ''}`} onClick={() => toggle(ch.key)} aria-pressed={on}>
                <span className="rem-channel-icon"><ch.icon size={18} /></span>
                <span className="rem-channel-text"><strong>{ch.label}</strong><small>{ch.note}</small></span>
                <span className="rem-channel-state">{ready[ch.key] ? <Badge tone="green">Set up</Badge> : <Badge tone="amber">Not set up</Badge>}<span className={`rem-tick${on ? ' on' : ''}`}>{on && <Check size={13} />}</span></span>
              </button>
            )
          })}
        </div>
        {notReady.length > 0 && <p className="rem-warn">{notReady.map((x) => CHANNELS.find((k) => k.key === x)!.label).join(' and ')} {notReady.length === 1 ? 'is' : 'are'} not set up yet: those reminders wait in the queue and go once {notReady.length === 1 ? 'it is' : 'they are'} set up. <button type="button" className="link-button" onClick={goChannels}>Set up now</button></p>}
        {!c.channels.length && <p className="rem-warn">No channel ticked: no reminder will be sent.</p>}
      </div>

      <div className="panel set-card">
        <div className="rem-step-head"><span className="rem-num">2</span><div><h2>When</h2><p>The steps each installment goes through. Add or remove days.</p></div></div>
        <div className="rem-timeline">
          {steps.length ? steps.map((s, i) => (
            <div key={s.key} className={`rem-dot ${s.tone}`}>
              <span className="rem-bullet" />{i < steps.length - 1 && <span className="rem-line" />}
              <strong>{s.top}</strong><small>{s.bottom}</small>
            </div>
          )) : <p className="section-hint" style={{ margin: 0 }}>No step: nothing will be sent.</p>}
        </div>
        <div className="rem-when">
          <div><h3>Before the due date</h3><DayChips values={c.daysBefore} set={(v) => setC({ ...c, daysBefore: v })} tone="soon" unit="before" /></div>
          <div><h3>On the due date</h3><Toggle label="Remind on the day it is due" value={c.onDueDay} set={(v) => setC({ ...c, onDueDay: v })} /></div>
          <div><h3>After it is overdue</h3><DayChips values={c.overdueDays} set={(v) => setC({ ...c, overdueDays: v })} tone="late" unit="overdue" /></div>
        </div>
      </div>

      <div className="panel set-card">
        <div className="rem-step-head"><span className="rem-num">3</span><div><h2>Wording</h2><p>Click a fill-in to add it where the cursor is. SMS must match your DLT template word for word.</p></div></div>
        <div className="rem-messages">
          {([['soon', 'Before the due date', 'soon'], ['today', 'On the due date', 'due'], ['overdue', 'Overdue', 'late']] as const).map(([k, label, tone]) => (
            <div key={k} className={`rem-msg ${tone}`}>
              <div className="rem-msg-head"><span className={`rem-pill ${tone}`}>{label}</span><small>{c.texts[k].length} characters</small></div>
              <textarea id={`rem-${k}`} rows={4} value={c.texts[k]} onChange={(e) => setC({ ...c, texts: { ...c.texts, [k]: e.target.value } })} aria-label={`${label} message`} />
              <div className="rem-fillins">
                {FILLINS.map((f) => (
                  <button key={f} type="button" onClick={() => {
                    const el = document.getElementById(`rem-${k}`) as HTMLTextAreaElement | null
                    const t = c.texts[k], at = el?.selectionStart ?? t.length, ins = `{{${f}}}`
                    setC({ ...c, texts: { ...c.texts, [k]: t.slice(0, at) + ins + t.slice(el?.selectionEnd ?? at) } })
                  }}>{f}</button>
                ))}
              </div>
              <div className="rem-bubble"><small>Preview</small><p>{fillSample(c.texts[k])}</p></div>
            </div>
          ))}
        </div>
      </div>

      <div className={`rem-savebar${dirty ? ' dirty' : ''}`}>
        <span>{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</span>
        <Err msg={error} />
        <div className="row-actions">
          {dirty && <button type="button" className="button secondary" onClick={() => { setC(cfg); setError('') }}>Undo changes</button>}
          <button type="button" className="button primary" disabled={pending || !dirty} onClick={save}>{pending ? 'Saving…' : 'Save reminder settings'}</button>
        </div>
      </div>
    </div>
  )
}

// ---- Scheduled jobs

/**
 * Head office: start a branch's (or every branch's) HR afresh from a day. Tick what to reset; type RESET.
 * Locked payrolls and released payslips always stay.
 */
function ResetHrTab({ branches }: { branches: { id: string; name: string; code: string }[] }) {
  const notify = useNotify()
  const [branch, setBranch] = useState('')
  const [from, setFrom] = useState('')
  const [word, setWord] = useState('')
  const [parts, setParts] = useState({ attendance: true, leaves: true, tasks: false, reports: true, payroll: false })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const ITEMS: [keyof typeof parts, string, string][] = [
    ['attendance', 'Attendance', 'Check-in / check-out records before the day are deleted for good; those days are not counted (not absent, not cut from pay); waiting attendance corrections are closed.'],
    ['leaves', 'Leaves', 'Waiting leave applications before the day are cancelled; leave balances count only leaves from the day on (and that leave year’s “already used” counts are dropped).'],
    ['reports', 'Weekly reports', 'Weeks before the day are no longer overdue.'],
    ['tasks', 'Tasks', 'Open and in-progress tasks given before the day are cancelled.'],
    ['payroll', 'Payroll drafts', 'Draft payrolls of months before the day’s month are deleted (locked ones and payslips stay).'],
  ]
  const go = () => start(async () => {
    setErr('')
    const r = await resetHrDataAction({ branchId: branch, from, confirm: word, parts })
    if (!r.ok) return setErr(r.error)
    const d = r.data!
    setWord('')
    notify(`Reset from ${from} for ${d.branches} branch${d.branches === 1 ? '' : 'es'}: ${d.attendance} attendance records, ${d.leaves} leave applications, ${d.tasks} tasks, ${d.payroll} payroll drafts`)
  })
  return (
    <div className="panel" style={{ padding: 18, display: 'grid', gap: 14, border: '2px solid #fecaca' }}>
      <div><h2 style={{ margin: 0 }} className="text-red">Reset HR data</h2>
        <p className="section-hint" style={{ margin: '4px 0 0' }}>Start a branch’s HR afresh from a day, e.g. 1 December: tick what to reset. Records before that day go; records on that day stay - “Everything so far” resets today too. This cannot be undone for deleted records. Locked payrolls and released payslips always stay.</p></div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 4 }}>Branch<select value={branch} onChange={(e) => setBranch(e.target.value)}><option value="">Pick a branch…</option><option value="all">Every branch</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label style={{ display: 'grid', gap: 4 }}>Start from<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <button type="button" className="filter-button" onClick={() => setFrom(new Date(Date.now() + 330 * 60_000 + 86_400_000).toISOString().slice(0, 10))}>Everything so far (today too)</button>
      </div>
      <div style={{ display: 'grid', gap: 8 }}>
        {ITEMS.map(([k, label, what]) => (
          <label key={k} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: 10, borderRadius: 10, border: '1px solid #e2e8f0', cursor: 'pointer', background: parts[k] ? '#fef2f2' : undefined }}>
            <input type="checkbox" checked={parts[k]} onChange={(e) => setParts({ ...parts, [k]: e.target.checked })} style={{ width: 20, height: 20, flex: 'none' }} />
            <span style={{ whiteSpace: 'normal' }}><strong>{label}</strong><br /><span className="section-hint">{what}</span></span>
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 4 }}>Type RESET<input value={word} placeholder="RESET" onChange={(e) => setWord(e.target.value)} style={{ width: 140 }} /></label>
        <button type="button" className="button primary" style={{ background: '#b91c1c' }} disabled={pending || !branch || !from || word.trim().toUpperCase() !== 'RESET' || !Object.values(parts).some(Boolean)} onClick={go}>{pending ? 'Resetting…' : 'Reset HR data'}</button>
      </div>
      <Err msg={err} />
    </div>
  )
}

function JobsTab({ cfg, info, runs, cronSecretSet, origin }: { cfg: JobsConfig; info: Record<string, { label: string; what: string }>; runs: NonNullable<SettingsData['admin']>['runs']; cronSecretSet: boolean; origin: string }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [c, setC] = useState<JobsConfig>({ ...cfg, purge: cfg.purge ?? { enabled: true, time: '03:00' }, leavers: cfg.leavers ?? { enabled: true, time: '00:30' }, payroll: cfg.payroll ?? { enabled: true, time: '06:30' } })
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const save = () => start(async () => { const r = await saveJobsAction(c); if (!r.ok) return setError(r.error); setError(''); notify('Schedule saved'); router.refresh() })
  const runNow = (job: 'reminders' | 'reconcile' | 'purge' | 'escalations' | 'daily_report' | 'leavers' | 'payroll') => start(async () => { const r = await runJobNowAction(job); notify(r.ok ? `${info[job].label}: done — ${Object.entries(r.data ?? {}).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k} ${v}`).join(', ')}` : r.error); router.refresh() })
  const last = (job: string) => runs.find((r) => r.job === job)
  return (
    <>
      <Section title="Who runs the jobs">
        <div className="set-checks">
          <label className={`set-check${c.scheduler === 'panel' ? ' on' : ''}`}><input type="radio" name="sched" checked={c.scheduler === 'panel'} onChange={() => setC({ ...c, scheduler: 'panel' })} /><span><b>The panel itself</b> (recommended) — at the times below, India time. Nothing to set up outside.</span></label>
          <label className={`set-check${c.scheduler === 'external' ? ' on' : ''}`}><input type="radio" name="sched" checked={c.scheduler === 'external'} onChange={() => setC({ ...c, scheduler: 'external' })} /><span><b>An outside scheduler</b> (Coolify Scheduled Task or cron) calls the job addresses below.</span></label>
        </div>
      </Section>
      {(['reminders', 'reconcile', 'purge', 'escalations', 'daily_report', 'leavers', 'payroll'] as const).map((job) => {
        const l = last(job)
        return (
          <Section key={job} title={info[job].label} about={info[job].what}
            actions={<>{l ? (l.ok === false ? <Badge tone="red">Last run failed</Badge> : l.ok ? <Badge tone="green">Last run OK</Badge> : <Badge tone="amber">Running</Badge>) : <Badge tone="slate">Never run</Badge>}<button type="button" className="filter-button" disabled={pending} onClick={() => runNow(job)}>Run now</button></>}>
            <div className="set-job">
              <Toggle label="Run every day" value={c[job].enabled} set={(v) => setC({ ...c, [job]: { ...c[job], enabled: v } })} />
              <label>At (India time)<input type="time" value={c[job].time} onChange={(e) => setC({ ...c, [job]: { ...c[job], time: e.target.value } })} disabled={c.scheduler !== 'panel'} /></label>
              <div className="set-last"><small>Last run</small><strong>{l ? when(l.startedAt) : '—'}</strong>{l?.error && <small className="text-red">{l.error}</small>}</div>
            </div>
            {c.scheduler === 'external' && <div className="set-code"><small>Call once a day (needs CRON_SECRET on the server{cronSecretSet ? ', which is set' : ' — not set yet'}):</small><CopyText text={`wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' ${origin}/api/jobs/${job}`} /></div>}
          </Section>
        )
      })}
      <Err msg={error} />
      <div className="modal-actions" style={{ marginBottom: 14 }}><button type="button" className="button primary" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save schedule'}</button></div>
      <Section title="Recent runs" about="Every run, by the panel, Run now or an outside scheduler. Webhooks are sent every minute and keep their own log (Integrations).">
        <div className="table-scroll"><table>
          <thead><tr><th>Job</th><th>Started</th><th>Result</th><th>Details</th></tr></thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td><strong>{info[r.job]?.label ?? r.job}</strong></td><td>{when(r.startedAt)}</td>
                <td>{r.ok === false ? <Badge tone="red">Failed</Badge> : r.ok ? <Badge tone="green">OK</Badge> : <Badge tone="amber">Running</Badge>}</td>
                <td className="set-summary">{r.error ?? Object.entries(r.summary ?? {}).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ')}</td>
              </tr>
            ))}
            {!runs.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No run yet.</td></tr>}
          </tbody>
        </table></div>
      </Section>
    </>
  )
}

// ---- Integrations: status, and webhooks for n8n / Zapier / Make

function IntegrationsTab({ status, hooks, events }: { status: IntegrationsData | null; hooks: WebhookRow[]; events: { key: string; label: string; what: string }[] }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [editing, setEditing] = useState<WebhookRow | 'new' | null>(null)
  const [log, setLog] = useState<{ hook: WebhookRow; rows: DeliveryRow[] } | null>(null)
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const label = (k: string) => (k === '*' ? 'Every event' : events.find((e) => e.key === k)?.label ?? k)
  return (
    <>
      <Section title="Webhooks — n8n, Zapier, Make and others" about="When something happens in the panel, it sends the details to your tool’s webhook address, within a minute. Use it to add leads to Google Sheets, message the team, start a follow-up flow, fill a CRM…"
        actions={<button type="button" className="button primary small" onClick={() => setEditing('new')}><Plus size={14} /> Add webhook</button>}>
        {!hooks.length && <p className="section-hint" style={{ margin: 0 }}>No webhook yet. Add one with the address your tool gives you (see “How to connect” below).</p>}
        <div className="set-hooks">
          {hooks.map((h) => (
            <div key={h.id} className="set-hook">
              <div className="set-hook-main">
                <div className="set-hook-title"><Webhook size={15} /><strong>{h.name}</strong>{h.isActive ? <Badge tone="green">On</Badge> : <Badge tone="slate">Paused</Badge>}{h.lastStatus != null && (h.lastStatus < 300 ? <Badge tone="blue">Last: {h.lastStatus}</Badge> : <Badge tone="red">Last: {h.lastStatus}</Badge>)}</div>
                <small className="set-url">{h.url}</small>
                <div className="doc-chips">{h.events.map((e) => <span key={e} className="doc-chip done">{label(e)}</span>)}</div>
                <small>Sent {h.sent} · waiting {h.pending} · failed {h.failed}{h.lastDeliveryAt ? ` · last ${when(h.lastDeliveryAt)}` : ''}{h.lastError ? ` · ${h.lastError}` : ''}</small>
              </div>
              <div className="row-actions">
                <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await testWebhookAction(h.id); notify(r.ok ? (r.data!.ok ? `Test delivered (HTTP ${r.data!.status})` : `Test failed: ${r.data!.error}`) : r.error); router.refresh() })}><Send size={13} /> Test</button>
                <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await webhookDeliveriesAction(h.id); if (r.ok) setLog({ hook: h, rows: r.data! }); else notify(r.error) })}>Log</button>
                <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await webhookSecretAction(h.id); if (r.ok && r.data) setSecret({ name: h.name, value: r.data }); else notify(r.ok ? 'Secret unreadable' : r.error) })}>Secret</button>
                <button type="button" className="filter-button" onClick={() => setEditing(h)}>Edit</button>
                {confirm === h.id
                  ? <button type="button" className="button wl-danger-fill small" disabled={pending} onClick={() => start(async () => { const r = await deleteWebhookAction(h.id); notify(r.ok ? 'Webhook deleted' : r.error); setConfirm(null); router.refresh() })}>Delete for good</button>
                  : <button type="button" className="filter-button icon-only" title="Delete" aria-label={`Delete ${h.name}`} onClick={() => setConfirm(h.id)}><Trash2 size={14} /></button>}
              </div>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Events" about="What each event sends. Every delivery is a JSON POST: { event, id, occurredAt, data }.">
        <div className="set-events">{events.map((e) => <div key={e.key}><code>{e.key}</code><strong>{e.label}</strong><small>{e.what}</small></div>)}</div>
      </Section>
      <Section title="How to connect">
        <details className="set-help" open><summary>n8n</summary><ol>
          <li>Add a <b>Webhook</b> node, method <b>POST</b>; copy its <b>Production URL</b>.</li>
          <li>Here, <b>Add webhook</b> with that URL and pick the events. Activate the workflow in n8n, then press <b>Test</b> here.</li>
          <li>The data is under <code>body.data</code> (e.g. <code>{'{{$json.body.data.phone}}'}</code>). Add a Google Sheets, Slack, WhatsApp or HTTP node after it.</li>
        </ol></details>
        <details className="set-help"><summary>Zapier</summary><ol><li>Make a Zap with trigger <b>Webhooks by Zapier → Catch Hook</b> and copy the hook URL.</li><li>Add it here, press <b>Test</b>, then in Zapier “Test trigger” to pick up the sample.</li></ol></details>
        <details className="set-help"><summary>Make (Integromat)</summary><ol><li>Add the <b>Webhooks → Custom webhook</b> module, copy the address.</li><li>Add it here and press <b>Test</b> so Make learns the data structure.</li></ol></details>
        <details className="set-help"><summary>Checking it really came from the panel (optional)</summary><p>Each request has <code>X-Techcadd-Signature: sha256=…</code>, an HMAC-SHA256 of the raw body using the webhook’s <b>Secret</b>. Compute the same and compare. Also sent: <code>X-Techcadd-Event</code> and <code>X-Techcadd-Delivery</code>.</p><p>Failed deliveries are retried after 1 min, 5 min, 30 min, 2 h and 6 h.</p></details>
      </Section>
      {status && <Section title="Connection status" about="Each outside service, whether it is working, and how to set it up."><IntegrationsPanel data={status} isSuper embedded /></Section>}
      {editing && <WebhookForm hook={editing === 'new' ? null : editing} events={events} onClose={() => setEditing(null)} onDone={(m, s) => { setEditing(null); notify(m); if (s) setSecret(s); router.refresh() }} />}
      {log && (
        <Modal title={`Deliveries — ${log.hook.name}`} onClose={() => setLog(null)}>
          <div className="table-scroll" style={{ maxHeight: 420 }}><table>
            <thead><tr><th>When</th><th>Event</th><th>Result</th><th>Tries</th></tr></thead>
            <tbody>
              {log.rows.map((d) => <tr key={d.id} title={JSON.stringify(d.payload, null, 2)}><td>{when(d.createdAt)}</td><td><code>{d.event}</code></td><td>{d.status === 'sent' ? <Badge tone="green">Sent{d.responseStatus ? ` ${d.responseStatus}` : ''}</Badge> : d.status === 'failed' ? <Badge tone="red">{d.error ?? 'Failed'}</Badge> : <Badge tone="amber">{d.error ? `Retrying: ${d.error}` : 'Waiting'}</Badge>}</td><td>{d.attempts}</td></tr>)}
              {!log.rows.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>Nothing sent yet.</td></tr>}
            </tbody>
          </table></div>
          <p className="section-hint">Point at a row to see what was sent.</p>
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setLog(null)}>Close</button></div>
        </Modal>
      )}
      {secret && (
        <Modal title={`Signing secret — ${secret.name}`} onClose={() => setSecret(null)}>
          <p className="section-hint" style={{ margin: '-6px 0 10px' }}>Only needed if your tool checks the signature. Keep it private.</p>
          <CopyText text={secret.value} label="Copy secret" />
          <div className="modal-actions"><button type="button" className="button primary" onClick={() => setSecret(null)}>Done</button></div>
        </Modal>
      )}
    </>
  )
}

function WebhookForm({ hook, events, onClose, onDone }: { hook: WebhookRow | null; events: { key: string; label: string; what: string }[]; onClose: () => void; onDone: (m: string, secret?: { name: string; value: string }) => void }) {
  const [name, setName] = useState(hook?.name ?? '')
  const [url, setUrl] = useState(hook?.url ?? '')
  const [picked, setPicked] = useState<string[]>(hook?.events ?? ['lead.created'])
  const [active, setActive] = useState(hook?.isActive ?? true)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const all = picked.includes('*')
  const flip = (k: string) => setPicked(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked.filter((x) => x !== '*'), k])
  return (
    <Modal title={hook ? `Edit webhook — ${hook.name}` : 'Add webhook'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        if (hook) { const r = await updateWebhookAction(hook.id, { name, url, events: picked, isActive: active }); if (!r.ok) return setError(r.error); onDone('Webhook saved') }
        else { const r = await createWebhookAction({ name, url, events: picked }); if (!r.ok) return setError(r.error); onDone('Webhook added: press Test to check it', { name, value: r.data!.secret }) }
      }) }}>
        <div className="wl-form">
          <label className="wide">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. n8n — new leads to Google Sheet" required /></label>
          <label className="wide">Webhook address (URL)<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://n8n.yourdomain.com/webhook/…" required /></label>
        </div>
        <h3 className="set-sub">Send these events</h3>
        <div className="set-checks col">
          <label className={`set-check${all ? ' on' : ''}`}><input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : ['*'])} /><span><b>Every event</b> (also ones added later)</span></label>
          {events.map((e) => <label key={e.key} className={`set-check${picked.includes(e.key) || all ? ' on' : ''}`}><input type="checkbox" disabled={all} checked={all || picked.includes(e.key)} onChange={() => flip(e.key)} /><span><b>{e.label}</b> <code>{e.key}</code><small>{e.what}</small></span></label>)}
        </div>
        {hook && <Toggle label="Active" value={active} set={setActive} hint="Paused webhooks get nothing (events are not kept for them)." />}
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : hook ? 'Save' : 'Add webhook'}</button></div>
      </form>
    </Modal>
  )
}

// ---- API access

function ApiTab({ keys, datasets, branches, origin }: { keys: ApiKeyRow[]; datasets: NonNullable<SettingsData['admin']>['datasets']; branches: { id: string; name: string; code: string }[]; origin: string }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [making, setMaking] = useState(false)
  const [made, setMade] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const base = `${origin}/api/v1`
  const live = keys.filter((k) => !k.revokedAt)
  return (
    <>
      <Section title="API keys" about="Read-only keys for business tools: Power BI, Excel, Google Looker Studio, Metabase, n8n, your own scripts. Each key reads only the data you tick, optionally for one branch."
        actions={<button type="button" className="button primary small" onClick={() => setMaking(true)}><Plus size={14} /> New API key</button>}>
        <div className="table-scroll"><table>
          <thead><tr><th>Name</th><th>Key</th><th>Can read</th><th>Branch</th><th>Last used</th><th>Status</th><th /></tr></thead>
          <tbody>
            {keys.map((k) => {
              const expired = !!k.expiresAt && new Date(k.expiresAt) < new Date()
              return (
                <tr key={k.id}>
                  <td><strong>{k.name}</strong><small>Made {when(k.createdAt)}</small></td>
                  <td><code>{k.prefix}…</code></td>
                  <td><div className="doc-chips">{k.scopes.map((s) => <span key={s} className="doc-chip done">{s}</span>)}</div></td>
                  <td>{k.branch ?? 'All branches'}</td>
                  <td>{k.lastUsedAt ? <>{when(k.lastUsedAt)}<small>{k.useCount} calls{k.lastUsedIp ? ` · ${k.lastUsedIp}` : ''}</small></> : 'Never'}</td>
                  <td>{k.revokedAt ? <Badge tone="slate">Revoked</Badge> : expired ? <Badge tone="amber">Expired</Badge> : <Badge tone="green">Active</Badge>}{k.expiresAt && !k.revokedAt && <small>until {when(k.expiresAt)}</small>}</td>
                  <td>{!k.revokedAt && (confirm === k.id
                    ? <button type="button" className="button wl-danger-fill small" disabled={pending} onClick={() => start(async () => { const r = await revokeApiKeyAction(k.id); notify(r.ok ? 'Key revoked: it stops working at once' : r.error); setConfirm(null); router.refresh() })}>Revoke for good</button>
                    : <button type="button" className="filter-button" onClick={() => setConfirm(k.id)}>Revoke</button>)}</td>
                </tr>
              )
            })}
            {!keys.length && <tr><td colSpan={7} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No API key yet.</td></tr>}
          </tbody>
        </table></div>
        {live.length > 0 && <p className="section-hint" style={{ margin: '8px 0 0' }}>A lost key cannot be shown again: revoke it and make a new one.</p>}
      </Section>

      <Section title="How to call it" about="One address per dataset. All are GET requests and return JSON (or CSV with format=csv).">
        <div className="set-code"><small>Base address</small><CopyText text={base} /></div>
        <div className="set-params">
          <div><code>Authorization: Bearer tc_live_…</code><small>The key (or send it as <code>X-API-Key</code>).</small></div>
          <div><code>from=2026-04-01&amp;to=2026-04-30</code><small>Dates (YYYY-MM-DD) on each dataset’s main date.</small></div>
          <div><code>branch=MOH</code><small>One branch by its code (keys made for one branch always get only that branch).</small></div>
          <div><code>limit=1000&amp;offset=0</code><small>Up to 5000 rows per call; the answer’s <code>next</code> gives the next offset.</small></div>
          <div><code>format=csv</code><small>A CSV file instead of JSON (amounts in rupees).</small></div>
        </div>
        <div className="set-code"><small>Example</small><CopyText text={`curl -H "Authorization: Bearer tc_live_YOUR_KEY" "${base}/registrations?from=2026-04-01&format=csv"`} /></div>
      </Section>

      <Section title="Datasets" about="Click one to see its fields.">
        {datasets.map((d) => (
          <details key={d.key} className="set-help">
            <summary><code>/{d.key}</code> — {d.label} <small>({d.what} Dates filter on <code>{d.dateField}</code>.)</small></summary>
            <div className="set-fields">{d.fields.map((f) => <div key={f.key}><code>{f.key}</code><small>{f.about}</small></div>)}</div>
            <CopyText text={`${base}/${d.key}?format=csv`} />
          </details>
        ))}
      </Section>

      <Section title="Connect a tool">
        <details className="set-help" open><summary>Power BI Desktop</summary><ol>
          <li><b>Get data → Web → Advanced</b>.</li>
          <li>URL parts: <code>{`${base}/payments?format=csv&limit=5000`}</code></li>
          <li>HTTP request header: <b>Authorization</b> = <code>Bearer tc_live_YOUR_KEY</code>. OK → Load.</li>
          <li>Repeat for other datasets; join them on <code>reg_no</code>. In Power BI Service, set the data source credentials to <b>Anonymous</b> (the key is in the header) to schedule refresh.</li>
        </ol></details>
        <details className="set-help"><summary>Excel</summary><ol><li><b>Data → From Web → Advanced</b>, URL as above with <code>format=csv</code>.</li><li>Add the header <b>Authorization</b> = <code>Bearer tc_live_YOUR_KEY</code>. Refresh any time with <b>Data → Refresh All</b>.</li></ol></details>
        <details className="set-help"><summary>n8n</summary><ol><li><b>HTTP Request</b> node, GET <code>{`${base}/leads?from={{$today.minus(1,'day').toFormat('yyyy-MM-dd')}}`}</code></li><li>Authentication: <b>Generic → Header Auth</b>, name <code>Authorization</code>, value <code>Bearer tc_live_YOUR_KEY</code>. Use a Schedule trigger for daily pulls.</li></ol></details>
        <details className="set-help"><summary>Google Sheets / Looker Studio</summary><p>Sheets’ IMPORTDATA cannot send a header, so pull with n8n (or Apps Script <code>UrlFetchApp.fetch(url, {'{ headers: { Authorization: "Bearer …" } }'})</code>) into a sheet, and point Looker Studio at that sheet.</p></details>
      </Section>
      {making && <ApiKeyForm datasets={datasets} branches={branches} onClose={() => setMaking(false)} onDone={(key) => { setMaking(false); setMade(key); router.refresh() }} />}
      {made && (
        <Modal title="Your new API key" onClose={() => setMade(null)}>
          <p className="section-hint" style={{ margin: '-6px 0 10px' }}><b>Copy it now.</b> For safety it is not kept and cannot be shown again.</p>
          <CopyText text={made} label="Copy key" />
          <div className="modal-actions"><button type="button" className="button primary" onClick={() => setMade(null)}>I have copied it</button></div>
        </Modal>
      )}
    </>
  )
}

function ApiKeyForm({ datasets, branches, onClose, onDone }: { datasets: NonNullable<SettingsData['admin']>['datasets']; branches: { id: string; name: string; code: string }[]; onClose: () => void; onDone: (key: string) => void }) {
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>([])
  const [branchId, setBranchId] = useState('')
  const [expires, setExpires] = useState(0)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title="New API key" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await createApiKeyAction({ name, scopes, branchId: branchId || null, expiresInDays: expires }); if (!r.ok) return setError(r.error); onDone(r.data!) }) }}>
        <div className="wl-form">
          <label className="wide">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Power BI — head office dashboard" required /></label>
          <label>Branch<select value={branchId} onChange={(e) => setBranchId(e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}</select></label>
          <label>Expires<select value={expires} onChange={(e) => setExpires(Number(e.target.value))}><option value={0}>Never</option><option value={30}>In 30 days</option><option value={90}>In 90 days</option><option value={365}>In a year</option></select></label>
        </div>
        <h3 className="set-sub">May read</h3>
        <div className="set-checks col">
          {datasets.map((d) => <label key={d.key} className={`set-check${scopes.includes(d.key) ? ' on' : ''}`}><input type="checkbox" checked={scopes.includes(d.key)} onChange={() => setScopes(scopes.includes(d.key) ? scopes.filter((x) => x !== d.key) : [...scopes, d.key])} /><span><b>{d.label}</b> <code>/{d.key}</code><small>{d.what}</small></span></label>)}
        </div>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Making…' : 'Make key'}</button></div>
      </form>
    </Modal>
  )
}

// ---- Maintenance mode (head office)

/** A date-time for the picker (India time, YYYY-MM-DDTHH:mm) and back to an ISO time. */
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString().slice(0, 16) : '')
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : null)

function MaintenanceTab({ cfg }: { cfg: MaintenanceConfig }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [message, setMessage] = useState(cfg.message)
  const [until, setUntil] = useState(toLocal(cfg.until))
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const save = (on: boolean) => start(async () => {
    setErr('')
    const r = await saveMaintenanceAction({ on, message, until: fromLocal(until) })
    if (!r.ok) return setErr(r.error)
    notify(on ? (cfg.on ? 'Maintenance message saved' : 'Maintenance mode is ON') : 'Maintenance mode is OFF: the panel is open again')
    router.refresh()
  })
  return (
    <div className="panel" style={{ padding: 20, display: 'grid', gap: 14, maxWidth: 760 }}>
      <div className={`mt-banner`} style={cfg.on ? {} : { background: '#f0fdf4', borderColor: '#bbf7d0', color: '#166534' }}>
        <Power size={16} />
        <strong>{cfg.on ? 'Maintenance mode is ON' : 'Maintenance mode is off'}</strong>
        <span>{cfg.on ? `since ${cfg.startedAt ? new Date(cfg.startedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '—'}${cfg.startedBy ? ` by ${cfg.startedBy}` : ''}` : 'The panel is open to everyone.'}</span>
      </div>
      <p className="section-hint" style={{ margin: 0 }}>
        While it is on, everyone except head office — branch staff, trainers, counselors and students (panel and app) — sees the maintenance page instead of the panel.
        Certificate verification by link or QR code keeps working, and head office can still sign in and use everything. It reaches every server within a few seconds.
      </p>
      <label className="full-label">Message on the maintenance page<textarea rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      <label className="full-label">Expected back by (optional, India time)<input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
      <Err msg={err} />
      <div className="row-actions">
        {cfg.on ? <>
          <button type="button" className="button secondary" disabled={pending} onClick={() => save(true)}>Save message</button>
          <button type="button" className="button primary" disabled={pending} onClick={() => save(false)}><Power size={15} /> Turn maintenance off</button>
        </> : <button type="button" className="button primary wl-danger-fill" disabled={pending} onClick={() => save(true)}><Wrench size={15} /> Turn maintenance on</button>}
        <a className="filter-button" href="/maintenance" target="_blank" rel="noreferrer">See the page</a>
      </div>
    </div>
  )
}

// ---- B2B commission

function B2bTab({ pct }: { pct: number }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [v, setV] = useState(String(pct))
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const example = Math.round(1000 * (Number(v) || 0)) / 100
  return (
    <div className="panel" style={{ padding: 20, display: 'grid', gap: 14, maxWidth: 680 }}>
      <p className="section-hint" style={{ margin: 0 }}>
        B2B partners earn this % of every rupee their students pay (each installment as it is paid). A partner can have their own % (B2B Partners → Edit).
        The % of a lead is fixed when the partner sends it, so a change here applies to leads sent from now on; what partners earned before stays as it was.
      </p>
      <label className="full-label">Default commission %<input type="number" min="0" max="100" step="0.5" value={v} onChange={(e) => setV(e.target.value)} style={{ maxWidth: 160 }} /></label>
      <p className="section-hint" style={{ margin: 0 }}>Example: a student pays ₹1,000 of a ₹10,000 course → the partner earns ₹{example.toLocaleString('en-IN')}; on the remaining ₹9,000 they can expect ₹{(example * 9).toLocaleString('en-IN')} more.</p>
      <Err msg={err} />
      <div className="row-actions"><button type="button" className="button primary" disabled={pending} onClick={() => start(async () => { const r = await saveB2bDefaultPctAction(Number(v)); if (!r.ok) return setErr(r.error); setErr(''); notify('Commission % saved'); router.refresh() })}>{pending ? 'Saving…' : 'Save'}</button></div>
    </div>
  )
}

/** Several e-mails / numbers, one per line (commas work too). Keeps what is typed, so Enter starts the next line. */
function ListBox({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = useState(value.join('\n'))
  const parse = (t: string) => t.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)
  const joined = value.join('\n')
  // a change from outside (saved, reset): show it, unless it is what is already typed
  useEffect(() => { if (parse(text).join('\n') !== joined) setText(joined) }, [joined]) // eslint-disable-line react-hooks/exhaustive-deps
  return <textarea rows={3} value={text} placeholder={placeholder} onChange={(e) => { setText(e.target.value); onChange(parse(e.target.value)) }} />
}
