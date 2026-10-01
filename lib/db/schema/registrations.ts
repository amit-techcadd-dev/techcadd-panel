import { date, index, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { branches, courses, departments, lookups, users } from './core'
import { enquiries, persons } from './admissions'

const id = () => uuid('id').primaryKey().defaultRandom()

export const registrationStatusEnum = pgEnum('registration_status', ['active', 'on_hold', 'discontinued', 'completed'])
export const registrationKindEnum = pgEnum('registration_kind', ['new', 'upgrade'])

// A person enrolling in a course. Personal details live on `persons` (P2), not here.
export const registrations = pgTable(
  'registrations',
  {
    id: id(),
    regNo: text('reg_no').notNull(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    personId: uuid('person_id').notNull().references(() => persons.id),
    enquiryId: uuid('enquiry_id').references(() => enquiries.id),
    kind: registrationKindEnum('kind').notNull().default('new'),
    previousRegistrationId: uuid('previous_registration_id'), // set for upgrades
    departmentId: uuid('department_id').notNull().references(() => departments.id),
    courseId: uuid('course_id').references(() => courses.id),
    classModeId: uuid('class_mode_id').references(() => lookups.id),
    enrollmentDate: date('enrollment_date').notNull(),
    totalFee: integer('total_fee').notNull().default(0), // paise
    status: registrationStatusEnum('status').notNull().default('active'),
    legacyRegNo: text('legacy_reg_no'), // ID from the old records (Excel/paper), kept as-is on import (insti.md §11)
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('registrations_reg_no_uq').on(t.regNo),
    unique('registrations_enquiry_uq').on(t.enquiryId), // one enquiry converts once
    unique('registrations_legacy_uq').on(t.branchId, t.legacyRegNo), // re-running an import never duplicates
    index('registrations_branch_status_idx').on(t.branchId, t.status),
    index('registrations_person_idx').on(t.personId),
  ],
)

// Append-only history: covers the "Registration update" screen.
export const registrationEvents = pgTable(
  'registration_events',
  {
    id: id(),
    registrationId: uuid('registration_id').notNull().references(() => registrations.id),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    byUser: uuid('by_user').references(() => users.id),
    fromStatus: registrationStatusEnum('from_status'),
    toStatus: registrationStatusEnum('to_status').notNull(),
    note: text('note'),
  },
  (t) => [index('registration_events_reg_idx').on(t.registrationId, t.at)],
)

export type RegistrationStatus = (typeof registrationStatusEnum.enumValues)[number]
