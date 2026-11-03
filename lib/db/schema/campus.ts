import { sql } from 'drizzle-orm'
import { boolean, customType, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { branches, users } from './core'
import { enquiries } from './admissions'
import { eventParticipants, events } from './events'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

export type ContactType = 'tpo' | 'staff' | 'hod' | 'principal' | 'coordinator' | 'other'
export type ContactStatus = 'pending' | 'active' | 'rejected' | 'blocked'
export type CollegeStatus = 'pending' | 'verified' | 'blocked'
export type ActivityKind = 'technical_seminar' | 'workshop' | 'industrial_visit' | 'college_event' | 'guest_lecture' | 'placement_drive' | 'career_guidance' | 'tech_demo'
export type BookingStatus = 'draft' | 'submitted' | 'under_review' | 'approved' | 'confirmed' | 'reschedule_requested' | 'completed' | 'cancelled' | 'rejected'
export type SlotTime = 'morning' | 'afternoon' | 'full_day'
export type DocKind = 'certificate' | 'photo' | 'report' | 'attendance' | 'placement' | 'feedback' | 'brochure' | 'other'
export type CollegeLeadSource = 'quiz' | 'event' | 'signup' | 'manual' | 'upload'

// Campus Connect and College Leads (migration 0118).
export const colleges = pgTable('colleges', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  website: text('website'),
  siteHost: text('site_host'),
  address: text('address'),
  city: text('city'),
  state: text('state'),
  pincode: text('pincode'),
  university: text('university'),
  accreditation: text('accreditation'),
  departments: text('departments'),
  coursesOffered: text('courses_offered'),
  studentStrength: integer('student_strength'),
  placementCoordinator: text('placement_coordinator'),
  otherContacts: text('other_contacts'),
  branchId: uuid('branch_id').references(() => branches.id),
  managerId: uuid('manager_id').references(() => users.id),
  status: text('status').$type<CollegeStatus>().notNull().default('pending'),
  pendingChanges: jsonb('pending_changes').$type<Record<string, unknown> | null>(),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('colleges_name_uq').on(sql`lower(name)`), uniqueIndex('colleges_site_uq').on(t.siteHost).where(sql`site_host IS NOT NULL`)])

export const campusContacts = pgTable('campus_contacts', {
  id: uuid('id').primaryKey().defaultRandom(),
  collegeId: uuid('college_id').notNull().references(() => colleges.id),
  userId: uuid('user_id').notNull().unique('campus_contacts_user_id_key').references(() => users.id),
  type: text('type').$type<ContactType>().notNull(),
  otherType: text('other_type'),
  name: text('name').notNull(),
  designation: text('designation'),
  department: text('department'),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  status: text('status').$type<ContactStatus>().notNull().default('pending'),
  statusReason: text('status_reason'),
  selfSignup: boolean('self_signup').notNull().default(false),
  noticesSeenAt: timestamp('notices_seen_at', { withTimezone: true }),
  verifiedBy: uuid('verified_by').references(() => users.id),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('campus_contacts_college_idx').on(t.collegeId), index('campus_contacts_waiting_idx').on(t.createdAt).where(sql`status = 'pending'`)])

export const campusProgrammes = pgTable('campus_programmes', {
  id: uuid('id').primaryKey().defaultRandom(),
  domain: text('domain').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  outcomes: text('outcomes'),
  duration: text('duration'),
  audience: text('audience'),
  prerequisites: text('prerequisites'),
  mode: text('mode').$type<'online' | 'offline' | 'both'>().notNull().default('both'),
  certificate: boolean('certificate').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, () => [uniqueIndex('campus_programmes_uq').on(sql`lower(domain)`, sql`lower(title)`)])

export const campusBookings = pgTable('campus_bookings', {
  id: uuid('id').primaryKey().defaultRandom(),
  bookingNo: text('booking_no').notNull().unique('campus_bookings_booking_no_key'),
  collegeId: uuid('college_id').notNull().references(() => colleges.id),
  contactId: uuid('contact_id').references(() => campusContacts.id),
  activity: text('activity').$type<ActivityKind>().notNull(),
  programmeId: uuid('programme_id').references(() => campusProgrammes.id),
  topic: text('topic'),
  preferredDate: date('preferred_date').notNull(),
  alternateDate: date('alternate_date'),
  preferredTime: text('preferred_time').$type<SlotTime>().notNull().default('morning'),
  department: text('department'),
  targetStudents: text('target_students'),
  expectedStrength: integer('expected_strength'),
  semester: text('semester'),
  venue: text('venue'),
  requirements: text('requirements'),
  status: text('status').$type<BookingStatus>().notNull().default('submitted'),
  confirmedDate: date('confirmed_date'),
  confirmedTime: text('confirmed_time').$type<SlotTime>(),
  branchId: uuid('branch_id').references(() => branches.id),
  assignedTo: uuid('assigned_to').references(() => users.id),
  staffNote: text('staff_note'),
  rescheduleDate: date('reschedule_date'),
  rescheduleReason: text('reschedule_reason'),
  studentsAttended: integer('students_attended'),
  eventId: uuid('event_id').references(() => events.id),
  decidedBy: uuid('decided_by').references(() => users.id),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('campus_bookings_college_idx').on(t.collegeId, t.createdAt), index('campus_bookings_status_idx').on(t.status, t.preferredDate), index('campus_bookings_confirmed_idx').on(t.confirmedDate).where(sql`confirmed_date IS NOT NULL`)])

export const campusBlockedDates = pgTable('campus_blocked_dates', {
  day: date('day').primaryKey(),
  reason: text('reason').notNull(),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const campusDrives = pgTable('campus_drives', {
  id: uuid('id').primaryKey().defaultRandom(),
  collegeId: uuid('college_id').references(() => colleges.id),
  company: text('company').notNull(),
  jobRole: text('job_role').notNull(),
  qualification: text('qualification'),
  eligibleBranches: text('eligible_branches'),
  batch: text('batch'),
  minScore: text('min_score'),
  ctc: text('ctc'),
  location: text('location'),
  selectionProcess: text('selection_process'),
  description: text('description'),
  deadline: date('deadline'),
  driveDate: date('drive_date'),
  interviewSchedule: text('interview_schedule'),
  results: text('results'),
  eventId: uuid('event_id').references(() => events.id),
  isPublished: boolean('is_published').notNull().default(true),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('campus_drives_list_idx').on(t.isPublished, t.driveDate)])

export const campusDocuments = pgTable('campus_documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  collegeId: uuid('college_id').references(() => colleges.id),
  bookingId: uuid('booking_id').references(() => campusBookings.id),
  kind: text('kind').$type<DocKind>().notNull(),
  title: text('title').notNull(),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  data: bytea('data').notNull(),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('campus_documents_college_idx').on(t.collegeId, t.createdAt)])

export const campusFeedback = pgTable('campus_feedback', {
  id: uuid('id').primaryKey().defaultRandom(),
  bookingId: uuid('booking_id').notNull().unique('campus_feedback_booking_id_key').references(() => campusBookings.id),
  collegeId: uuid('college_id').notNull().references(() => colleges.id),
  contactId: uuid('contact_id').references(() => campusContacts.id),
  overall: integer('overall').notNull(),
  content: integer('content').notNull(),
  speaker: integer('speaker').notNull(),
  interactive: integer('interactive').notNull(),
  wouldRepeat: boolean('would_repeat').notNull(),
  suggestions: text('suggestions'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const campusMessages = pgTable('campus_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  collegeId: uuid('college_id').notNull().references(() => colleges.id),
  contactId: uuid('contact_id').references(() => campusContacts.id),
  kind: text('kind').$type<'suggestion' | 'support'>().notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  reply: text('reply'),
  repliedBy: uuid('replied_by').references(() => users.id),
  repliedAt: timestamp('replied_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('campus_messages_college_idx').on(t.collegeId, t.createdAt), index('campus_messages_open_idx').on(t.createdAt).where(sql`replied_at IS NULL`)])

export const campusNotices = pgTable('campus_notices', {
  id: uuid('id').primaryKey().defaultRandom(),
  collegeId: uuid('college_id').references(() => colleges.id),
  title: text('title').notNull(),
  body: text('body'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('campus_notices_idx').on(t.collegeId, t.createdAt)])

export const collegeLeads = pgTable('college_leads', {
  id: uuid('id').primaryKey().defaultRandom(),
  collegeId: uuid('college_id').references(() => colleges.id),
  collegeName: text('college_name'),
  siteHost: text('site_host'),
  sourceUrl: text('source_url'),
  source: text('source').$type<CollegeLeadSource>().notNull(),
  eventId: uuid('event_id').references(() => events.id),
  participantId: uuid('participant_id').references(() => eventParticipants.id),
  name: text('name').notNull(),
  phone: text('phone'),
  phoneNorm: text('phone_norm'),
  email: text('email'),
  course: text('course'),
  department: text('department'),
  yearOfStudy: text('year_of_study'),
  location: text('location'),
  message: text('message'),
  quizScore: integer('quiz_score'),
  quizTotal: integer('quiz_total'),
  quizPassed: boolean('quiz_passed'),
  branchId: uuid('branch_id').references(() => branches.id),
  matchedBy: text('matched_by').$type<'college' | 'website' | 'location' | 'event' | 'manual'>(),
  enquiryId: uuid('enquiry_id').references(() => enquiries.id),
  placedBy: uuid('placed_by').references(() => users.id),
  placedAt: timestamp('placed_at', { withTimezone: true }),
  problem: text('problem'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('college_leads_participant_uq').on(t.participantId).where(sql`participant_id IS NOT NULL`), index('college_leads_branch_idx').on(t.branchId, t.createdAt), index('college_leads_college_idx').on(t.collegeId, t.createdAt), index('college_leads_site_idx').on(t.siteHost, t.createdAt), index('college_leads_enquiry_idx').on(t.enquiryId)])
