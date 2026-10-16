// The WhatsApp messages the panel sends, in one place: which outbox templates each covers, the AiSensy API campaign
// that sends it, and the approved WhatsApp template behind that campaign (its exact wording, to submit in AiSensy).
// The provider, Settings → WhatsApp & SMS and the tests all read this list; nothing else names a campaign.
// The wording students read lives in Settings → Reminders and fills {{1}}, so it can change without a new approval.

/** `text`: the message as written in Settings (e.g. the fee reminder wording, already filled in for the student). */
export type WaParam = 'text'

export type WaMessage = {
  label: string
  /** Outbox templates (notifications.template) sent with this message. */
  covers: readonly string[]
  /** The AiSensy API campaign's name, as created under Campaigns → API (can be changed in Settings). */
  campaign: string
  /** The WhatsApp template the campaign sends, as submitted in AiSensy → Manage → Template Message. */
  template: { name: string; category: 'UTILITY' | 'MARKETING'; language: 'en'; body: string; sample: string[] }
  /** What fills {{1}}, {{2}}… in order. */
  params: readonly WaParam[]
}

export const WA_MESSAGES = {
  fee_reminder: {
    label: 'Fee reminders',
    covers: ['fee_due_soon', 'fee_due_today', 'fee_overdue', 'settings_test'],
    campaign: 'techcadd_installment_reminder',
    template: {
      name: 'techcadd_installment_reminder',
      category: 'UTILITY',
      language: 'en',
      body: 'Fee reminder from techcadd\n\n{{1}}\n\nIf you have already paid, please ignore this message. For any help, reply here or visit your branch office.',
      sample: ['Dear Aman, your ₹5,000 installment for REG-2026-MOH-0042 is due on 15 Nov 2026. - techcadd Mohali'],
    },
    params: ['text'],
  },
} as const satisfies Record<string, WaMessage>

export type WaMessageKey = keyof typeof WA_MESSAGES
export const WA_KEYS = Object.keys(WA_MESSAGES) as WaMessageKey[]

/** The message an outbox template goes out as, or null when the panel has no WhatsApp message for it. */
export function waMessageFor(template: string): WaMessageKey | null {
  return WA_KEYS.find((k) => (WA_MESSAGES[k].covers as readonly string[]).includes(template)) ?? null
}

/**
 * Template parameters as WhatsApp takes them: one line each (no new lines or tabs, no runs of spaces) and never
 * empty, or the message is refused.
 */
export function waParams(key: WaMessageKey, v: { text: string }): string[] {
  return WA_MESSAGES[key].params.map((p) => v[p].replace(/\s+/g, ' ').trim().slice(0, 900) || '-')
}
