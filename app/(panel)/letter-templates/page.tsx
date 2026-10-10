export const dynamic = 'force-dynamic'
import { LetterTemplateEditor } from '@/components/letter-template-editor'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import type { LetterKind } from '@/lib/letters/standard'
import { getTemplate } from '@/modules/letters/service'

// Documents / Letter Templates (head office): edit the internship letters' wording (?kind=internship_offer|internship_completion).
export default async function Page({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { actor } = await requirePage('Letter Templates')
  const kind: LetterKind = (await searchParams).kind === 'internship_completion' ? 'internship_completion' : 'internship_offer'
  const t = await withTenant(actor, (tx) => getTemplate(tx, kind))
  return <LetterTemplateEditor key={`${kind}${t.updatedAt}`} kind={kind} body={t.body} edited={t.edited} updatedAt={t.updatedAt} />
}
