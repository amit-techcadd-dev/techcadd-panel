export const dynamic = 'force-dynamic'
import { LetterTemplateEditor } from '@/components/letter-template-editor'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import type { LetterKind } from '@/lib/letters/standard'
import { getTemplate, listTemplates } from '@/modules/letters/service'

// Documents / Letter Templates (head office): the internship letters' wording, several named templates per letter
// (?kind=internship_offer|internship_completion&id=<template>; no id = Standard).
export default async function Page({ searchParams }: { searchParams: Promise<{ kind?: string; id?: string }> }) {
  const { actor } = await requirePage('Letter Templates')
  const sp = await searchParams
  const kind: LetterKind = sp.kind === 'internship_completion' ? 'internship_completion' : 'internship_offer'
  const id = sp.id && /^[0-9a-f-]{36}$/i.test(sp.id) ? sp.id : null
  const d = await withTenant(actor, async (tx) => ({ t: await getTemplate(tx, kind, id), list: await listTemplates(tx, kind) }))
  return <LetterTemplateEditor key={`${kind}${d.t.id}${d.t.updatedAt}`} kind={kind} template={d.t} templates={d.list} />
}
