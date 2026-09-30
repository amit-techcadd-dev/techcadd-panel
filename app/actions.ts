'use server'
// Thin server actions: authenticate -> validate -> call the module service inside withTenant.
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { ACTING_BRANCH_COOKIE, getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { createBranch, type CreateBranchInput } from '@/modules/branches/service'
import { createEnquiry, logCall, transitionEnquiry } from '@/modules/enquiries/service'
import type { CreateEnquiryInput, LogCallInput, TransitionInput } from '@/modules/enquiries/validators'
import { applyDiscount, listReceipts, recordPayment, type DiscountInput, type RecordPaymentInput } from '@/modules/fees/service'
import { createRegistration, transitionRegistration } from '@/modules/registrations/service'
import type { CreateRegistrationInput, RegTransitionInput } from '@/modules/registrations/validators'

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string; path: (string | number)[] }[] }).issues
    const msg = zod ? zod.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : e instanceof Error ? e.message : 'Something went wrong'
    return { ok: false, error: msg }
  }
}

export async function setActingBranchAction(branchId: string) {
  const { session } = await getActor()
  if (session.role !== 'super_admin') return
  const jar = await cookies()
  if (branchId) jar.set(ACTING_BRANCH_COOKIE, branchId, { httpOnly: true, sameSite: 'lax', path: '/' })
  else jar.delete(ACTING_BRANCH_COOKIE)
  revalidatePath('/')
}

export async function createBranchAction(input: CreateBranchInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await createBranch(tx, actor, input)).id))
  if (res.ok) revalidatePath('/')
  return res
}

export async function createEnquiryAction(input: CreateEnquiryInput) {
  const { actor } = await getActor()
  const res = await run(() =>
    withTenant(actor, async (tx) => {
      const r = await createEnquiry(tx, actor, input)
      return { enquiryNo: r.enquiry.enquiryNo, existingPerson: r.personWasExisting }
    }),
  )
  if (res.ok) revalidatePath('/')
  return res
}

export async function logCallAction(input: LogCallInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await logCall(tx, actor, input)).call.id))
  if (res.ok) revalidatePath('/')
  return res
}

export async function transitionEnquiryAction(input: TransitionInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await transitionEnquiry(tx, actor, input)).status))
  if (res.ok) revalidatePath('/')
  return res
}

export async function createRegistrationAction(input: CreateRegistrationInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await createRegistration(tx, actor, input)).regNo))
  if (res.ok) revalidatePath('/')
  return res
}

export async function transitionRegistrationAction(input: RegTransitionInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await transitionRegistration(tx, actor, input)).status))
  if (res.ok) revalidatePath('/')
  return res
}

export async function recordPaymentAction(input: RecordPaymentInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => {
    const r = await recordPayment(tx, actor, input)
    return { receiptNo: r.receipt.receiptNo, balanceAfter: r.balanceAfter }
  }))
  if (res.ok) revalidatePath('/')
  return res
}

export async function applyDiscountAction(input: DiscountInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await applyDiscount(tx, actor, input)).balance))
  if (res.ok) revalidatePath('/')
  return res
}

// ---- Academics & certificates ---------------------------------------------
import { addAssessment, addBatchMember, approveCapstone, batchRoster, createBatch, createSession, markAttendance, type CreateBatchInput } from '@/modules/academics/service'
import { approveCertificate, rejectCertificate, requestCertificate, revokeCertificate } from '@/modules/certificates/service'
import { createCourse, type CreateCourseInput } from '@/modules/catalog/service'

export async function createCourseAction(input: CreateCourseInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await createCourse(tx, actor, input)).id))
  if (res.ok) revalidatePath('/')
  return res
}

export async function createBatchAction(input: CreateBatchInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await createBatch(tx, actor, input)).id))
  if (res.ok) revalidatePath('/')
  return res
}

export async function addBatchMemberAction(batchId: string, registrationId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => addBatchMember(tx, actor, batchId, registrationId)))
  if (res.ok) revalidatePath('/')
  return res
}

export async function loadRosterAction(batchId: string, date: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => batchRoster(tx, actor, batchId, date)))
}

export async function saveAttendanceAction(batchId: string, date: string, marks: { registrationId: string; present: boolean }[]) {
  const { actor } = await getActor()
  return run(() =>
    withTenant(actor, async (tx) => {
      const s = await createSession(tx, actor, { batchId, sessionDate: date })
      await markAttendance(tx, actor, s.id, marks)
      return batchRoster(tx, actor, batchId, date)
    }),
  )
}

export async function addCapstoneAction(registrationId: string, title: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => (await addAssessment(tx, actor, { registrationId, kind: 'capstone', title })).id))
}

export async function approveCapstoneAction(assessmentId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => { await approveCapstone(tx, actor, assessmentId) }))
  if (res.ok) revalidatePath('/')
  return res
}

export async function requestCertificateAction(registrationId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await requestCertificate(tx, actor, registrationId)).eligibility.reasons))
  if (res.ok) revalidatePath('/')
  return res
}

export async function approveCertificateAction(requestId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await approveCertificate(tx, actor, requestId)).certNo))
  if (res.ok) revalidatePath('/')
  return res
}

export async function rejectCertificateAction(requestId: string, reason: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => rejectCertificate(tx, actor, requestId, reason)))
  if (res.ok) revalidatePath('/')
  return res
}

export async function revokeCertificateAction(certificateId: string, reason: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => { await revokeCertificate(tx, actor, certificateId, reason) }))
  if (res.ok) revalidatePath('/')
  return res
}

// ---- Calls, staff, settings ------------------------------------------------
import { promoteCall } from '@/modules/enquiries/service'
import { createStudentLogin, createUser, setUserActive, type CreateUserInput } from '@/modules/users/service'
import { updateRule } from '@/modules/settings/service'

export async function promoteCallAction(callId: string, departmentId: string | null, classModeId: string | null) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await promoteCall(tx, actor, callId, { departmentId, classModeId })).enquiryNo))
  if (res.ok) revalidatePath('/')
  return res
}

export async function createUserAction(input: CreateUserInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => {
    const r = await createUser(tx, actor, input)
    return { email: r.user.email, tempPassword: r.tempPassword }
  }))
  if (res.ok) revalidatePath('/')
  return res
}

export async function setUserActiveAction(userId: string, active: boolean) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => { await setUserActive(tx, actor, userId, active) }))
  if (res.ok) revalidatePath('/')
  return res
}

export async function updateRuleAction(key: string, value: number) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => updateRule(tx, actor, key, value)))
  if (res.ok) revalidatePath('/')
  return res
}

export async function loadReceiptsAction(registrationId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => (await listReceipts(tx, actor, registrationId)).map((r) => ({ ...r, paidAt: r.paidAt.toISOString() }))))
}

export async function addGradeAction(registrationId: string, kind: 'assignment' | 'test', title: string, score: number, maxScore: number) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => (await addAssessment(tx, actor, { registrationId, kind, title, score, maxScore })).id))
}

export async function createStudentLoginAction(registrationId: string, email: string | null) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => {
    const r = await createStudentLogin(tx, actor, { registrationId, email })
    return { email: r.user.email, tempPassword: r.tempPassword }
  }))
  if (res.ok) revalidatePath('/')
  return res
}
