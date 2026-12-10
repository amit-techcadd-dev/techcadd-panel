import { canManageBranchChannel, canManageBranchEmail, getConfig } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { authorisedSignatureInfo, getSignatureChoice, signatureImage } from '@/modules/catalog/categories'
import { listRules } from '@/modules/settings/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Settings (as app/(panel)/settings): the topics this person gets, in the panel's order and by the same
// rules — Business rules and Certificates for everyone who may see them; the branch's own e-mail / WhatsApp / SMS for
// whoever holds each tick in the branch; Branch channels, E-mail, WhatsApp & SMS, campaigns, reminders, scheduled jobs,
// integrations, API access and Reset HR data for head office; Maintenance and B2B commission for whoever holds those
// ticks. `native` topics come with their data here; the rest (mail servers, tokens and keys) open in the panel.
// Passwords and tokens never come here at all.
export const GET = staffRoute('Settings', async ({ ctx: { actor, ok, isSuper } }) => {
  const canEdit = ok('update', 'setting')
  const headOffice = ok('integrations', 'setting') && (isSuper || !actor.branchId)
  const canLetters = ok('letters', 'setting')
  const maintenanceOk = isSuper && ok('maintenance', 'setting')
  const b2bOk = ok('commission', 'b2b')
  const base = await withTenant(actor, async (tx) => ({
    rules: await listRules(tx),
    signatures: canLetters ? { choice: await getSignatureChoice(tx), signer: await authorisedSignatureInfo(tx), image: await signatureImage(tx, { authorised: true }) } : null,
  }))
  const [maintenance, b2b] = await Promise.all([maintenanceOk ? getConfig('maintenance') : null, b2bOk ? getConfig('b2b') : null])
  const sections: { key: string; label: string; native: boolean }[] = [
    { key: 'rules', label: 'Business rules', native: true },
    ...(canLetters ? [{ key: 'certificates', label: 'Certificates', native: true }] : []),
    ...(canManageBranchEmail(actor) ? [{ key: 'branch-email', label: 'Branch e-mail', native: false }] : []),
    ...(canManageBranchChannel(actor, 'whatsapp') || canManageBranchChannel(actor, 'sms') ? [{ key: 'branch-messaging', label: 'Branch WhatsApp & SMS', native: false }] : []),
    ...(ok('channels', 'setting') && (isSuper || !actor.branchId) ? [{ key: 'channels', label: 'Branch channels', native: false }] : []),
    ...(headOffice ? [
      { key: 'email', label: 'E-mail', native: false }, { key: 'messaging', label: 'WhatsApp & SMS', native: false },
      { key: 'campaigns', label: 'WhatsApp campaigns', native: false }, { key: 'reminders', label: 'Reminders', native: false },
      { key: 'jobs', label: 'Scheduled jobs', native: false }, { key: 'integrations', label: 'Integrations', native: false },
      { key: 'api', label: 'API access', native: false },
    ] : []),
    ...(b2bOk ? [{ key: 'b2b', label: 'B2B commission', native: true }] : []),
    ...(maintenanceOk ? [{ key: 'maintenance', label: 'Maintenance', native: true }] : []),
    ...(headOffice ? [{ key: 'reset', label: 'Reset HR data', native: false }] : []),
  ]
  return plain({
    sections, rules: base.rules, canEdit, canLetters, signatures: base.signatures,
    maintenance: maintenance?.config ?? null, b2b: b2b ? { defaultPct: b2b.config.defaultPct } : null,
  })
})
