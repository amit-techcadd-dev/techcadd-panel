export const dynamic = 'force-dynamic'
import { sql } from 'drizzle-orm'
import { CertificateSignatures } from '@/components/certificate-signatures'
import { SettingsTabs, type SettingsData } from '@/components/settings-tabs'
import { appOrigin } from '@/lib/app-url'
import {
  branchEmailReady, canManageBranchChannel, canManageBranchEmail, getBranchChannels, getBranchEmail, getBranchSms, getBranchWhatsapp, getConfig, smsReady, whatsappReady,
} from '@/lib/config/store'
import { JOBS } from '@/lib/job-registry'
import { requirePage } from '@/lib/panel/base'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { authorisedSignatureInfo, getSignatureChoice, signatureImage } from '@/modules/catalog/categories'
import { DATASETS, listApiKeys } from '@/modules/integrations/api'
import { EVENTS, listWebhooks } from '@/modules/integrations/webhooks'
import { integrations } from '@/modules/reports/integrations'
import { listRules } from '@/modules/settings/service'
import { listCampaigns } from '@/modules/notifications/broadcasts'

// Settings, in tabs: business rules and certificate signatures for everyone who may see them; e-mail, WhatsApp &
// SMS, reminders, scheduled jobs, integrations and API access for head office; the branch's own mail server for its
// branch manager (and head office while working in a branch). Passwords and tokens never reach
// the page: only whether one is saved.
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const b = await requirePage('Settings')
  const { tab } = await searchParams
  const canEdit = b.ok('update', 'setting')
  // e-mail, WhatsApp, SMS, jobs, webhooks and API keys are the same for every branch: the tick, on a head-office login
  const headOffice = b.ok('integrations', 'setting') && (b.isSuper || !b.actor.branchId)
  const canLetters = b.ok('letters', 'setting')
  const base = await withTenant(b.actor, async (tx) => ({
    rules: await listRules(tx), choice: await getSignatureChoice(tx), signer: await authorisedSignatureInfo(tx), image: await signatureImage(tx, { authorised: true }),
    integrations: headOffice ? await integrations(tx, b.actor) : null,
  }))

  // the acting branch's own e-mail, WhatsApp and SMS, for whoever holds each tick there (shown only where head office
  // put that channel on the branch's own: Settings → Branch channels)
  const mayWa = canManageBranchChannel(b.actor, 'whatsapp'), maySms = canManageBranchChannel(b.actor, 'sms')
  const sources = canManageBranchEmail(b.actor) || mayWa || maySms ? await getBranchChannels(b.actor.branchId!) : null
  let branchEmail: SettingsData['branchEmail'] = null
  if (sources && canManageBranchEmail(b.actor)) {
    const e = await getBranchEmail(b.actor.branchId!)
    // a first setup starts switched on: filling it in is the point
    branchEmail = { branchName: b.user.branchName, source: sources.email, config: e.saved ? e.config : { ...e.config, enabled: true }, hasPassword: !!e.secrets.password, saved: e.saved, updatedAt: e.updatedAt }
  }
  let branchMessaging: SettingsData['branchMessaging'] = null
  if (sources && (mayWa || maySms)) {
    const [w, s] = await Promise.all([mayWa ? getBranchWhatsapp(b.actor.branchId!) : null, maySms ? getBranchSms(b.actor.branchId!) : null])
    branchMessaging = {
      branchName: b.user.branchName,
      whatsapp: w && { source: sources.whatsapp, config: w.config, hasToken: !!w.secrets.token, hasApiKey: !!w.secrets.apiKey, saved: w.saved, updatedAt: w.updatedAt },
      sms: s && { source: sources.sms, config: s.config, hasAuthKey: !!s.secrets.authKey, saved: s.saved, updatedAt: s.updatedAt },
    }
  }

  // Branch channels (head office, its own tick): each branch, what it uses per channel, and whether its own is set up
  let branchChannels: SettingsData['branchChannels'] = null
  if (b.ok('channels', 'setting') && (b.isSuper || !b.actor.branchId)) {
    const list = (await withSystem((tx) => tx.execute<{ id: string; name: string; code: string }>(sql`select id, name, code from branches where is_active order by name`))).rows
    branchChannels = await Promise.all(list.map(async (x) => {
      const [channels, e, w, s] = await Promise.all([getBranchChannels(x.id), getBranchEmail(x.id), getBranchWhatsapp(x.id), getBranchSms(x.id)])
      return { ...x, channels, ready: { email: branchEmailReady(e), whatsapp: whatsappReady(w.config, w.secrets), sms: smsReady(s.config, s.secrets) } }
    }))
  }

  let admin: SettingsData['admin'] = null
  if (headOffice) {
    const [email, whatsapp, sms, reminders, jobs] = await Promise.all([getConfig('email'), getConfig('whatsapp'), getConfig('sms'), getConfig('reminders'), getConfig('jobs')])
    const data = await withSystem(async (tx) => ({
      webhooks: await listWebhooks(tx),
      keys: await listApiKeys(tx),
      campaigns: await listCampaigns(tx),
      branches: (await tx.execute<{ id: string; name: string; code: string }>(sql`select id, name, code from branches where is_active order by name`)).rows,
      runs: (await tx.execute<{ id: string; job: string; started_at: string; finished_at: string | null; ok: boolean | null; error: string | null; summary: Record<string, unknown> | null }>(sql`
        select id, job, started_at::text, finished_at::text, ok, error, summary from job_runs order by started_at desc limit 30`)).rows,
    }))
    admin = {
      email: { config: email.config, hasPassword: !!email.secrets.password, saved: email.saved, updatedAt: email.updatedAt },
      whatsapp: { config: whatsapp.config, hasToken: !!whatsapp.secrets.token, hasApiKey: !!whatsapp.secrets.apiKey, saved: whatsapp.saved, updatedAt: whatsapp.updatedAt },
      sms: { config: sms.config, hasAuthKey: !!sms.secrets.authKey, saved: sms.saved, updatedAt: sms.updatedAt },
      campaigns: data.campaigns,
      reminders: reminders.config,
      jobs: jobs.config,
      jobInfo: Object.fromEntries(Object.entries(JOBS).map(([k, j]) => [k, { label: j.label, what: j.what }])),
      runs: data.runs.map((r) => ({ id: r.id, job: r.job, startedAt: r.started_at, finishedAt: r.finished_at, ok: r.ok, error: r.error, summary: r.summary })),
      cronSecretSet: !!process.env.CRON_SECRET,
      webhooks: data.webhooks,
      events: EVENTS.map((e) => ({ ...e })),
      keys: data.keys,
      datasets: Object.entries(DATASETS).map(([key, d]) => ({ key, label: d.label, what: d.what, dateField: d.dateField, fields: d.fields })),
      branches: data.branches,
      origin: await appOrigin(),
    }
  }

  // maintenance mode: head office with its tick
  const maintenance = b.isSuper && b.ok('maintenance', 'setting') ? (await getConfig('maintenance')).config : null
  // B2B: the default commission % (whoever holds the tick)
  const b2b = b.ok('commission', 'b2b') ? (await getConfig('b2b')).config : null

  return (
    <SettingsTabs
      tab={tab ?? 'rules'}
      data={{ rules: base.rules, canEdit, integrations: base.integrations, branchEmail, branchMessaging, branchChannels, admin, maintenance, b2b }}
      signatures={canLetters ? <CertificateSignatures key="signatures" choice={base.choice} signer={base.signer} image={base.image} canEdit={canLetters} /> : null}
    />
  )
}
