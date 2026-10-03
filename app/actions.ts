'use server'
// Thin server actions: authenticate -> validate -> call the module service inside withTenant.
import { cookies, headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { ACTING_BRANCH_COOKIE, getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { activateBranch, branchSetup, createBranch, resendLogin, roleNames, shareStaff, staffElsewhere, unshareStaff, updateBranch, type CreateBranchInput, type UpdateBranchInput } from '@/modules/branches/service'
import { mailLogins, type Mailed } from '@/modules/branches/welcome'
import { eq } from 'drizzle-orm'
import { branches } from '@/lib/db/schema'
import { appOrigin } from '@/lib/app-url'
import { callFollowUps, createEnquiry, deleteCall, deleteLead, enquiryTimeline, followUpCall, followUpLead, leadRecord, logCall, transitionEnquiry, updateCall, updateLead } from '@/modules/enquiries/service'
import type { CreateEnquiryInput, FollowUpCallInput, FollowUpLeadInput, LogCallInput, TransitionInput, UpdateCallInput, UpdateLeadInput } from '@/modules/enquiries/validators'
import { applyDiscount, listReceipts, recordPayment, type DiscountInput, type RecordPaymentInput } from '@/modules/fees/service'
import { createRegistration, transitionRegistration } from '@/modules/registrations/service'
import type { CreateRegistrationInput, RegTransitionInput } from '@/modules/registrations/validators'

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string; path: (string | number)[] }[] }).issues
    // Business rules throw plain Errors (shown to the user). Database/driver failures carry a code or a cause: log those.
    if (!zod && ((e as { code?: unknown }).code || (e as { cause?: unknown }).cause || !(e instanceof Error))) log.error('action.error', { error: e })
    const msg = zod ? zod.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : e instanceof Error ? e.message : 'Something went wrong'
    return { ok: false, error: msg }
  }
}

/** Super admin: any branch (or none). Staff serving several branches: one of their own. */
export async function setActingBranchAction(branchId: string) {
  const { session, myBranches } = await getActor()
  if (session.role !== 'super_admin' && !myBranches.some((b) => b.id === branchId)) return
  const jar = await cookies()
  if (branchId) jar.set(ACTING_BRANCH_COOKIE, branchId, { httpOnly: true, sameSite: 'lax', path: '/' })
  else jar.delete(ACTING_BRANCH_COOKIE)
  revalidatePath('/', 'layout')
}

// ---- Branches: create -> setup (details, counselor, accountant) -> activate -> logins mailed -------------
export type MailedLogin = Mailed

export async function createBranchAction(input: CreateBranchInput): Promise<ActionResult<{ id: string; code: string }>> {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => { const r = await createBranch(tx, actor, input); return { id: r.branch.id, code: r.branch.code } }))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function updateBranchAction(input: UpdateBranchInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => updateBranch(tx, actor, input)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function branchSetupAction(branchId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => branchSetup(tx, actor, branchId)))
}

/** People holding this role in the other branches, to share one of them with this branch. */
export async function staffElsewhereAction(branchId: string, role: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => staffElsewhere(tx, actor, branchId, role)))
}

export async function shareStaffAction(branchId: string, userId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => shareStaff(tx, actor, branchId, userId)))
}

export async function unshareStaffAction(branchId: string, userId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => unshareStaff(tx, actor, branchId, userId)))
}

/** Opens the branch and mails every login that has not been used yet. Passwords come back only for mails that failed. */
export async function activateBranchAction(branchId: string): Promise<ActionResult<Mailed[]>> {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => ({ ...(await activateBranch(tx, actor, branchId)), names: await roleNames(tx) })))
  if (!res.ok) return res
  revalidatePath('/', 'layout')
  return { ok: true, data: await mailLogins(res.data!.branch, res.data!.logins, res.data!.names, await appOrigin()) }
}

export async function resendLoginAction(userId: string): Promise<ActionResult<Mailed[]>> {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => ({ ...(await resendLogin(tx, actor, userId)), names: await roleNames(tx) })))
  if (!res.ok) return res
  return { ok: true, data: await mailLogins(res.data!.branch, res.data!.logins, res.data!.names, await appOrigin()) }
}

export async function createEnquiryAction(input: CreateEnquiryInput) {
  const { actor } = await getActor()
  const res = await run(() =>
    withTenant(actor, async (tx) => {
      const r = await createEnquiry(tx, actor, input)
      return { enquiryNo: r.enquiry.enquiryNo, existingPerson: r.personWasExisting }
    }),
  )
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function logCallAction(input: LogCallInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await logCall(tx, actor, input)).call.id))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function updateLeadAction(input: UpdateLeadInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => updateLead(tx, actor, input)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function followUpCallAction(input: FollowUpCallInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => followUpCall(tx, actor, input)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function callFollowUpsAction(callId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => (await callFollowUps(tx, actor, callId)).map((f) => ({ ...f, calledAt: f.calledAt.toISOString() }))))
}

export async function followUpLeadAction(input: FollowUpLeadInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => followUpLead(tx, actor, input)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function enquiryTimelineAction(enquiryId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => (await enquiryTimeline(tx, actor, enquiryId)).map((ev) => ({ ...ev, at: ev.at.toISOString() }))))
}

export async function leadRecordAction(kind: 'call' | 'enquiry', id: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => leadRecord(tx, actor, kind === 'call' ? 'call' : 'enquiry', id)))
}

export async function deleteLeadAction(enquiryId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => deleteLead(tx, actor, enquiryId)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function deleteCallAction(callId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => deleteCall(tx, actor, callId)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function updateCallAction(input: UpdateCallInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => updateCall(tx, actor, input)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function transitionEnquiryAction(input: TransitionInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await transitionEnquiry(tx, actor, input)).status))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function createRegistrationAction(input: CreateRegistrationInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await createRegistration(tx, actor, input)).regNo))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function transitionRegistrationAction(input: RegTransitionInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await transitionRegistration(tx, actor, input)).status))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function recordPaymentAction(input: RecordPaymentInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => {
    const r = await recordPayment(tx, actor, input)
    return { receiptNo: r.receipt.receiptNo, balanceAfter: r.balanceAfter }
  }))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function applyDiscountAction(input: DiscountInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await applyDiscount(tx, actor, input)).balance))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

// ---- Academics & certificates ---------------------------------------------
import { addAssessment, addBatchMember, approveCapstone, batchRoster, createBatch, createSession, markAttendance, type CreateBatchInput } from '@/modules/academics/service'
import { approveCertificate, clearCertificateFees, rejectCertificate, requestCertificate, revokeCertificate } from '@/modules/certificates/service'
import { addLeadCategory, createCourse, updateLeadCategory, type CreateCourseInput } from '@/modules/catalog/service'

export async function createCourseAction(input: CreateCourseInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await createCourse(tx, actor, input)).id))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function createBatchAction(input: CreateBatchInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await createBatch(tx, actor, input)).id))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function addBatchMemberAction(batchId: string, registrationId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => addBatchMember(tx, actor, batchId, registrationId)))
  if (res.ok) revalidatePath('/', 'layout')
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
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function requestCertificateAction(registrationId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await requestCertificate(tx, actor, registrationId)).eligibility.reasons))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function approveCertificateAction(requestId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await approveCertificate(tx, actor, requestId)).certNo))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function clearCertificateFeesAction(requestId: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => clearCertificateFees(tx, actor, requestId)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function rejectCertificateAction(requestId: string, reason: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => rejectCertificate(tx, actor, requestId, reason)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function revokeCertificateAction(certificateId: string, reason: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => { await revokeCertificate(tx, actor, certificateId, reason) }))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

// ---- Calls, staff, settings ------------------------------------------------
import { promoteCall } from '@/modules/enquiries/service'
import { createStudentLogin, createUser, resetUserPassword, setUserActive, setUserRoles, type CreateUserInput } from '@/modules/users/service'
import { deleteRole, saveRole, type SaveRoleInput } from '@/modules/roles/service'
import { changeOwnPassword } from '@/modules/auth/account'
import { cookieOptions, SESSION_COOKIE, signSession } from '@/lib/auth/session'
import { updateRule } from '@/modules/settings/service'

export async function promoteCallAction(callId: string, departmentId: string | null, classModeId: string | null) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => (await promoteCall(tx, actor, callId, { departmentId, classModeId })).enquiryNo))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export type NewMember = { email: string; status: 'emailed' | 'pending_activation' | 'show'; tempPassword?: string; error?: string }

/**
 * Adds a team member (several roles allowed). In a branch still being set up nothing is sent yet: the login goes out
 * when the branch is activated. In an active branch (or head office) the login is e-mailed now; the one-time password
 * is shown on screen only if that mail cannot be sent.
 */
export async function createUserAction(input: CreateUserInput): Promise<ActionResult<NewMember>> {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => {
    const r = await createUser(tx, actor, input)
    const [b] = r.user.branchId ? await tx.select().from(branches).where(eq(branches.id, r.user.branchId)) : [null]
    return { r, b, names: await roleNames(tx), roles: r.roles }
  }))
  if (!res.ok) return res
  revalidatePath('/', 'layout')
  const { r, b, names, roles } = res.data!
  if (b && b.status !== 'active') return { ok: true, data: { email: r.user.email, status: 'pending_activation' } }
  const [m] = await mailLogins(b, [{ userId: r.user.id, name: r.user.name, email: r.user.email, password: r.tempPassword, roles }], names, await appOrigin())
  return { ok: true, data: m.emailed ? { email: m.email, status: 'emailed' } : { email: m.email, status: 'show', tempPassword: r.tempPassword, error: m.error } }
}

export async function setUserActiveAction(userId: string, active: boolean) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, async (tx) => { await setUserActive(tx, actor, userId, active) }))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function addLeadCategoryAction(name: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => addLeadCategory(tx, actor, name)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function updateLeadCategoryAction(input: { id: string; name?: string; isActive?: boolean }) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => updateLeadCategory(tx, actor, input)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function updateRuleAction(key: string, value: number) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => updateRule(tx, actor, key, value)))
  if (res.ok) revalidatePath('/', 'layout')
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
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function resetUserPasswordAction(userId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => resetUserPassword(tx, actor, userId)))
}

/** Own password change. Also the ONLY action a user with a forced change may perform. Re-issues the session so they stay signed in. */
export async function changePasswordAction(current: string, next: string): Promise<ActionResult> {
  const { session } = await getActor({ allowMustChange: true })
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim()
  const r = await changeOwnPassword(session.userId, current, next, ip)
  if (!r.ok) return r
  // Every older session of this user is now void; this browser gets a fresh one for the new password version.
  const { iat: _iat, exp: _exp, ...rest } = session as typeof session & { iat?: number; exp?: number }
  const jar = await cookies()
  jar.set(SESSION_COOKIE, await signSession({ ...rest, pwv: r.pwv }), cookieOptions)
  revalidatePath('/', 'layout')
  return { ok: true }
}

// ---- Server-side search & paging for the list screens (25 per page) --------------------------
import { certificatePage } from '@/modules/certificates/service'
import { listFeesPage } from '@/modules/fees/service'
import { listCallsPage, listEnquiries, searchConvertibleEnquiries } from '@/modules/enquiries/service'
import { listRegistrations, searchActiveRegistrations } from '@/modules/registrations/service'
import type { ListQuery } from '@/lib/list-query'

const PAGE = 25

// Each list action takes the screen's ListQuery (search, filters, date range, sort); the services whitelist every part of it.

/** scope: 'visited' = the Enquiries screen, 'leads' = the Leads screen (not visited yet), 'all' = Enquiry update. */
async function enquiryPage(scope: 'visited' | 'leads' | 'all', query: ListQuery, page: number) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => {
    const r = await listEnquiries(tx, actor, { query, visited: scope === 'all' ? undefined : scope === 'visited', limit: PAGE, offset: page * PAGE })
    return { total: r.total, rows: r.rows.map((x) => ({ ...x, createdAt: x.createdAt.toISOString(), nextFollowUp: x.nextFollowUp ?? null, callAt: x.callAt?.toISOString() ?? null })) }
  }))
}
export const queryLeadsAction = async (query: ListQuery, page: number) => enquiryPage('leads', query, page)
export const queryAllEnquiriesAction = async (query: ListQuery, page: number) => enquiryPage('all', query, page)

export async function queryEnquiriesAction(query: ListQuery, page: number) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => {
    const r = await listEnquiries(tx, actor, { query, visited: true, limit: PAGE, offset: page * PAGE })
    return { total: r.total, rows: r.rows.map((x) => ({ ...x, createdAt: x.createdAt.toISOString(), nextFollowUp: x.nextFollowUp ?? null, callAt: x.callAt?.toISOString() ?? null })) }
  }))
}

export async function queryRegistrationsAction(query: ListQuery, page: number) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => {
    const r = await listRegistrations(tx, actor, { query, limit: PAGE, offset: page * PAGE })
    return { total: r.total, rows: r.rows.map((x) => ({ ...x, enrollmentDate: String(x.enrollmentDate) })) }
  }))
}

export async function queryFeesAction(query: ListQuery, page: number) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => listFeesPage(tx, actor, { query, limit: PAGE, offset: page * PAGE })))
}

export async function queryStudentsAction(query: ListQuery, page: number) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => certificatePage(tx, actor, { query, limit: PAGE, offset: page * PAGE })))
}

export async function queryCallsAction(query: ListQuery, page: number) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => {
    const r = await listCallsPage(tx, actor, { query, limit: PAGE, offset: page * PAGE })
    return { total: r.total, rows: r.rows.map((x) => ({ ...x, calledAt: x.calledAt.toISOString(), followUpDate: x.followUpDate ?? null })) }
  }))
}

export async function findEnquiriesToRegisterAction(q: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => searchConvertibleEnquiries(tx, actor, q)))
  return r.ok ? r.data ?? [] : []
}

export async function findStudentsAction(q: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => searchActiveRegistrations(tx, actor, q)))
  return r.ok ? r.data ?? [] : []
}

// ---- Registration documents (upload goes through POST /api/documents) ------------------------
import { deleteDocument, listDocuments } from '@/modules/documents/service'

export async function listDocumentsAction(registrationId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => listDocuments(tx, actor, registrationId)))
}

export async function deleteDocumentAction(id: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => deleteDocument(tx, actor, id)))
}

// ---- Roles & permissions ---------------------------------------------------------------------
export async function setUserRolesAction(userId: string, roles: string[]) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => setUserRoles(tx, actor, userId, roles)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function saveRoleAction(input: SaveRoleInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => saveRole(tx, actor, input)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function deleteRoleAction(key: string) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => deleteRole(tx, actor, key)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

// ---- Lead distribution & "My leads" ------------------------------------------------------------
import { distributeLeads, leadPool, type DistributeInput, type PoolInput } from '@/modules/leads/service'

export async function leadPoolAction(input: PoolInput) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => leadPool(tx, actor, input)))
}

export async function distributeLeadsAction(input: DistributeInput) {
  const { actor } = await getActor()
  const res = await run(() => withTenant(actor, (tx) => distributeLeads(tx, actor, input)))
  if (res.ok) revalidatePath('/', 'layout')
  return res
}

export async function queryMyLeadsAction(query: ListQuery, page: number) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, async (tx) => {
    const r = await listEnquiries(tx, actor, { query, mine: true, limit: PAGE, offset: page * PAGE })
    return { total: r.total, rows: r.rows.map((x) => ({ ...x, createdAt: x.createdAt.toISOString(), nextFollowUp: x.nextFollowUp ?? null, callAt: x.callAt?.toISOString() ?? null })) }
  }))
}
