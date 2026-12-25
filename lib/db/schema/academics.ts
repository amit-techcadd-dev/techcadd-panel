import { sql } from 'drizzle-orm'
import { boolean, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, time, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { branches, courses, departments, users } from './core'
import { registrations } from './registrations'
import { registrationDocuments } from './documents'
import { tests } from './teaching'

const id = () => uuid('id').primaryKey().defaultRandom()
const ts = (n: string) => timestamp(n, { withTimezone: true })

export const batches = pgTable(
  'batches',
  {
    id: id(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    name: text('name').notNull(),
    departmentId: uuid('department_id').notNull().references(() => departments.id),
    courseId: uuid('course_id').references(() => courses.id),
    trainerId: uuid('trainer_id').references(() => users.id),
    timing: text('timing'), // free text from before structured schedules; shown when days/times are not set
    days: integer('days').array(), // ISO weekdays the batch meets: 1 = Monday ... 7 = Sunday
    startTime: time('start_time'),
    endTime: time('end_time'),
    room: text('room'),
    remark: text('remark'),
    startDate: date('start_date'),
    capacity: integer('capacity'),
    isOnline: boolean('is_online').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: ts('created_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'), // in the Recycle Bin
    deletedBy: uuid('deleted_by').references(() => users.id),
  },
  (t) => [unique('batches_branch_name_uq').on(t.branchId, t.name), index('batches_trainer_idx').on(t.trainerId)],
)

export const batchMembers = pgTable(
  'batch_members',
  {
    batchId: uuid('batch_id').notNull().references(() => batches.id),
    registrationId: uuid('registration_id').notNull().references(() => registrations.id),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    joinedAt: ts('joined_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.batchId, t.registrationId] }), index('batch_members_registration_idx').on(t.registrationId)],
)

export const classSessions = pgTable(
  'class_sessions',
  {
    id: id(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    batchId: uuid('batch_id').notNull().references(() => batches.id),
    sessionDate: date('session_date').notNull(),
    topic: text('topic'),
    createdBy: uuid('created_by').references(() => users.id),
    /** the batch's trainer was away: this trainer took the class that day (marks its attendance and topics) */
    standInId: uuid('stand_in_id').references(() => users.id),
    standInNote: text('stand_in_note'),
    standInBy: uuid('stand_in_by').references(() => users.id),
  },
  (t) => [unique('class_sessions_batch_date_uq').on(t.batchId, t.sessionDate)],
)

export const attendance = pgTable(
  'attendance',
  {
    sessionId: uuid('session_id').notNull().references(() => classSessions.id),
    registrationId: uuid('registration_id').notNull().references(() => registrations.id),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    present: boolean('present').notNull(),
    /** on leave that day (L): not present, and the day is not held against them (migration 0130v) */
    onLeave: boolean('on_leave').notNull().default(false),
    markedBy: uuid('marked_by').references(() => users.id),
    /** the class day (copied from the session by a trigger): attendance counts from the student's joining date */
    sessionDate: date('session_date'),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.registrationId] }), index('attendance_registration_idx').on(t.registrationId)],
)

/** A day with no class, with a remark: one batch, every batch of a branch (batchId null) or every branch (both null). */
export const classHolidays = pgTable(
  'class_holidays',
  {
    id: id(),
    branchId: uuid('branch_id').references(() => branches.id),
    batchId: uuid('batch_id').references(() => batches.id),
    day: date('day').notNull(),
    remark: text('remark').notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('class_holidays_day_idx').on(t.day)],
)

export const assessmentKindEnum = pgEnum('assessment_kind', ['assignment', 'test', 'capstone'])

export const assessments = pgTable(
  'assessments',
  {
    id: id(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    registrationId: uuid('registration_id').notNull().references(() => registrations.id),
    kind: assessmentKindEnum('kind').notNull(),
    title: text('title').notNull(),
    score: integer('score'),
    maxScore: integer('max_score'),
    approvedBy: uuid('approved_by').references(() => users.id), // capstone: trainer sign-off
    tools: text('tools'), // capstone: what the project was built with, comma-separated (printed on the project certificate)
    approvedAt: ts('approved_at'),
    testId: uuid('test_id').references(() => tests.id, { onDelete: 'cascade' }), // a test of the batch (tests table); null for older one-off grades and the capstone
    sheetDocId: uuid('sheet_doc_id').references(() => registrationDocuments.id), // photo of the answer sheet (registration_documents)
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('assessments_reg_idx').on(t.registrationId, t.kind), uniqueIndex('assessments_test_reg_uq').on(t.testId, t.registrationId).where(sql`test_id IS NOT NULL`)],
)

export const certRequestStatusEnum = pgEnum('cert_request_status', ['pending', 'approved', 'rejected'])

export const certificateRequests = pgTable(
  'certificate_requests',
  {
    id: id(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    registrationId: uuid('registration_id').notNull().references(() => registrations.id),
    status: certRequestStatusEnum('status').notNull().default('pending'),
    blockingReasons: jsonb('blocking_reasons').$type<string[]>().notNull().default([]), // snapshot at request time
    requestedBy: uuid('requested_by').references(() => users.id),
    requestedAt: ts('requested_at').notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: ts('decided_at'),
    rejectionReason: text('rejection_reason'),
    feeClearedBy: uuid('fee_cleared_by').references(() => users.id), // accounts confirms nothing is due before issue
    feeClearedAt: ts('fee_cleared_at'),
    certCourseTitle: text('cert_course_title'), // what the certificate should print instead of the course name (null = the course's)
    certTools: text('cert_tools').array(), // the tools / modules it should list instead of the course's (null = the course's)
  },
  (t) => [index('cert_req_status_idx').on(t.branchId, t.status), index('certificate_requests_registration_idx').on(t.registrationId, t.requestedAt.desc())],
)

export const certificates = pgTable(
  'certificates',
  {
    id: id(),
    certNo: text('cert_no').notNull().unique(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    registrationId: uuid('registration_id').notNull().references(() => registrations.id), // one LIVE certificate each (a revoked one may be followed by a new one)
    requestId: uuid('request_id').references(() => certificateRequests.id),
    issuedAt: ts('issued_at').notNull().defaultNow(),
    issuedBy: uuid('issued_by').references(() => users.id),
    verificationHash: text('verification_hash').notNull().unique(),
    verificationSig: text('verification_sig'), // head office adopted a link this server did not make (lib/certificate-hash.ts)
    isRevoked: boolean('is_revoked').notNull().default(false),
    revokedReason: text('revoked_reason'),
    revokedAt: ts('revoked_at'), // revoking: head office only
    revokedBy: uuid('revoked_by').references(() => users.id),
    // the words printed, frozen at issue (null on older certificates: the course's own words are shown)
    courseTitle: text('course_title'),
    tools: text('tools').array(),
    toolsLabel: text('tools_label'), // 'Tools' or 'Modules'
    // corrections before it is locked (migration 0130g): what it prints instead (null = the issue date / the registration's own)
    issuedOn: date('issued_on'), joinedOn: date('joined_on'), endedOn: date('ended_on'), hours: integer('hours'),
    durationText: text('duration_text'), // the course length it prints, chosen at issue (migration 0187); null = the course's own
    lockedAt: ts('locked_at'), // printed (or locked by hand): nothing printed changes after this
    lockedBy: uuid('locked_by').references(() => users.id),
    // "Request printing" (migration 0184): only these show in Print Certificates; asking locks it too
    printRequestedAt: ts('print_requested_at'),
    printRequestedBy: uuid('print_requested_by').references(() => users.id),
  },
  (t) => [
    uniqueIndex('certificates_live_uq').on(t.registrationId).where(sql`NOT is_revoked`),
    index('certificates_registration_idx').on(t.registrationId, t.issuedAt.desc()),
    index('certificates_request_idx').on(t.requestId)],
)

// Each download of a certificate to print (Print Certificates): the certificate counts as printed once it has one.
// The log only grows; RLS keeps it to the branch, and only someone with printing:update adds to it.
export const certificatePrints = pgTable(
  'certificate_prints',
  {
    id: id(),
    certificateId: uuid('certificate_id').notNull().references(() => certificates.id),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    kind: text('kind').$type<'course' | 'project'>().notNull().default('course'),
    printedBy: uuid('printed_by').references(() => users.id),
    printedAt: ts('printed_at').notNull().defaultNow(),
  },
  (t) => [index('certificate_prints_certificate_idx').on(t.certificateId, t.kind, t.printedAt)],
)
