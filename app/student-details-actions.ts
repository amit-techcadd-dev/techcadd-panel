'use server'
// Registrations → Edit details (modules/registrations/details.ts): thin action, as in app/expense-actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { updateStudentDetails, type StudentDetailsInput } from '@/modules/registrations/details'

export async function updateStudentDetailsAction(registrationId: string, input: StudentDetailsInput) {
  const { actor } = await getActor()
  try {
    const data = await withTenant(actor, (tx) => updateStudentDetails(tx, actor, registrationId, input))
    revalidatePath('/registrations'); revalidatePath('/students'); revalidatePath('/fees')
    return { ok: true as const, data }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false as const, error: zod?.[0]?.message ?? userMessage(e, 'Could not save the details. Please try again.', 'action.error') }
  }
}
