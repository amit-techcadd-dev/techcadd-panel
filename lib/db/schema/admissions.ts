import { boolean, date, index, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { branches, courses, departments, leadCategories, lookups, users } from './core'

const id = () => uuid('id').primaryKey().defaultRandom()
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

// One human = one row (P2). Enquiry and registration both point here.
export const persons = pgTable(
  'persons',
  {
    id: id(),
    branchId: uuid('branch_id').notNull().references(() => branches.id), // home branch
    firstName: text('first_name').notNull(),
    lastName: text('last_name'),
    fatherName: text('father_name'),
    motherName: text('mother_name'),
    gender: text('gender'), // male | female | other
    dob: date('dob'),
    phone: text('phone').notNull(),
    phoneNorm: text('phone_norm').notNull(), // last 10 digits — dedup key
    altPhone: text('alt_phone'),
    guardianPhone: text('guardian_phone'),
    email: text('email'),
    address: text('address'),
    aadhaarNo: text('aadhaar_no'), // 12 digits, no spaces
    createdAt: createdAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    userId: uuid('user_id').references(() => users.id).unique(), // student portal login, if any
  },
  (t) => [unique('persons_branch_phone_uq').on(t.branchId, t.phoneNorm)],
)

// Latest row per person is the current occupation snapshot.
export const personOccupations = pgTable(
  'person_occupations',
  {
    id: id(),
    personId: uuid('person_id').notNull().references(() => persons.id),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    typeId: uuid('type_id').notNull().references(() => lookups.id), // lookups.kind = occupation_type
    schoolOrCollege: text('school_or_college'),
    qualification: text('qualification'),
    semester: text('semester'),
    jobRole: text('job_role'),
    company: text('company'),
    skills: text('skills'),
    country: text('country'),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('person_occ_person_idx').on(t.personId, t.validFrom)],
)

export const enquiryStatusEnum = pgEnum('enquiry_status', [
  'new', 'contacted', 'follow_up', 'demo', 'joined', 'not_joined', 'dead',
])

export const calls = pgTable(
  'calls',
  {
    id: id(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    personId: uuid('person_id').references(() => persons.id),
    calledAt: timestamp('called_at', { withTimezone: true }).notNull().defaultNow(),
    receivedBy: uuid('received_by').references(() => users.id),
    proposedFee: integer('proposed_fee'), // paise
    departmentId: uuid('department_id').references(() => departments.id),
    courseId: uuid('course_id').references(() => courses.id),
    status: text('status'),
    remarks: text('remarks'),
    followUpDate: date('follow_up_date'), // NEXT follow-up
    enquiryId: uuid('enquiry_id'), // set when the call is promoted to an enquiry
    // Lead details: always the latest state (each follow-up call is also kept in call_followups)
    callRemark: text('call_remark'), // what the caller said (remarks = the staff member's own note)
    interested: boolean('interested'),
    interestPct: integer('interest_pct'),
    expectedVisitDate: date('expected_visit_date'), // status "Will visit"
    deadReason: text('dead_reason'), // status "Dead lead"
    categoryId: uuid('category_id').references(() => leadCategories.id), // lead category
    assignedTo: uuid('assigned_to').references(() => users.id), // lead distribution: who follows this call up (may be in another branch)
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }), // deleted calls are hidden by the database (policy not_deleted)
    deletedBy: uuid('deleted_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('calls_branch_at_idx').on(t.branchId, t.calledAt)],
)

// Every follow-up call made on a random call (history; the call row holds the latest state).
export const callFollowups = pgTable(
  'call_followups',
  {
    id: id(),
    callId: uuid('call_id').notNull().references(() => calls.id),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    calledAt: timestamp('called_at', { withTimezone: true }).notNull().defaultNow(),
    byUser: uuid('by_user').references(() => users.id),
    status: text('status'),
    callRemark: text('call_remark'),
    remarks: text('remarks'),
    interested: boolean('interested'),
    interestPct: integer('interest_pct'),
    nextFollowUp: date('next_follow_up'),
    expectedVisitDate: date('expected_visit_date'),
    deadReason: text('dead_reason'),
    createdAt: createdAt(),
  },
  (t) => [index('call_followups_call_idx').on(t.callId, t.calledAt)],
)

export const enquiries = pgTable(
  'enquiries',
  {
    id: id(),
    enquiryNo: text('enquiry_no').notNull(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    personId: uuid('person_id').notNull().references(() => persons.id),
    sourceId: uuid('source_id').references(() => lookups.id),
    departmentId: uuid('department_id').references(() => departments.id),
    courseId: uuid('course_id').references(() => courses.id),
    classModeId: uuid('class_mode_id').references(() => lookups.id),
    courseFee: integer('course_fee'), // paise: the course's actual (full) fee quoted
    proposedFee: integer('proposed_fee'), // paise: the discounted / proposed fee offered
    actualFee: integer('actual_fee'), // paise: the fee agreed at registration
    demoBy: uuid('demo_by').references(() => users.id),
    assignedTo: uuid('assigned_to').references(() => users.id),
    assignedAt: timestamp('assigned_at', { withTimezone: true }), // when a lead was last handed to someone (lead distribution)
    expectedJoinDate: date('expected_join_date'),
    status: enquiryStatusEnum('status').notNull().default('new'),
    notJoinedReasonId: uuid('not_joined_reason_id').references(() => lookups.id),
    nextFollowUp: date('next_follow_up'),
    finalRemarks: text('final_remarks'),
    // Lead details (set when the lead is added, updated after each call)
    interested: boolean('interested'), // null = not asked yet
    interestPct: integer('interest_pct'), // 0-100, only when interested
    visited: boolean('visited').notNull().default(false), // the person came to the branch (a call becomes an enquiry at the visit)
    visitedAt: timestamp('visited_at', { withTimezone: true }),
    callDone: boolean('call_done').notNull().default(false),
    callAt: timestamp('call_at', { withTimezone: true }), // when the call was made (date + time)
    callRemark: text('call_remark'),
    location: text('location'), // where the person is (area / city)
    interestedBranchId: uuid('interested_branch_id').references(() => branches.id), // the branch they want to join
    categoryId: uuid('category_id').references(() => leadCategories.id), // lead category
    deletedAt: timestamp('deleted_at', { withTimezone: true }), // deleted leads are hidden by the database (policy not_deleted)
    deletedBy: uuid('deleted_by').references(() => users.id),
    legacyRef: text('legacy_ref'), // key from the old records, set only by the importer (insti.md §11)
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('enquiries_no_uq').on(t.enquiryNo),
    unique('enquiries_legacy_uq').on(t.branchId, t.legacyRef),
    index('enquiries_branch_status_idx').on(t.branchId, t.status),
    index('enquiries_person_idx').on(t.personId),
    index('enquiries_assigned_idx').on(t.assignedTo, t.status),
  ],
)

// Append-only history (P5): covers Followups and the "Enquiry update" screen.
export const enquiryEvents = pgTable(
  'enquiry_events',
  {
    id: id(),
    enquiryId: uuid('enquiry_id').notNull().references(() => enquiries.id),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    byUser: uuid('by_user').references(() => users.id),
    fromStatus: enquiryStatusEnum('from_status'),
    toStatus: enquiryStatusEnum('to_status').notNull(),
    followUpDate: date('follow_up_date'),
    note: text('note'),
  },
  (t) => [index('enquiry_events_enq_idx').on(t.enquiryId, t.at)],
)

export type EnquiryStatus = (typeof enquiryStatusEnum.enumValues)[number]
