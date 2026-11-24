'use server'
// Weekly reports (modules/hr/reports.ts): thin server actions, as in app/expense-actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { reviewReport, saveMyReport, type ReportInput } from '@/modules/hr/reports'
import { ackReview, saveReview, type ReviewInput } from '@/modules/hr/weekly'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}

export async function saveMyReportAction(input: ReportInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveMyReport(tx, actor, input)))
  if (r.ok) { revalidatePath('/my-hr'); revalidatePath('/weekly-reports') }
  return r
}

export async function reviewReportAction(id: string, note: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => reviewReport(tx, actor, id, note)))
  if (r.ok) revalidatePath('/weekly-reports')
  return r
}

/** Step 3: the manager's summary of someone's week (draft or shared). */
export async function saveReviewAction(input: ReviewInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveReview(tx, actor, input)))
  if (r.ok) { revalidatePath('/weekly-reports'); revalidatePath('/my-hr') }
  return r
}

/** Step 4: the employee acknowledges the shared summary of a week. */
export async function ackReviewAction(week: string, reply: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => ackReview(tx, actor, { week, reply })))
  if (r.ok) { revalidatePath('/weekly-reports'); revalidatePath('/my-hr') }
  return r
}
