import { sql } from 'drizzle-orm'
import { boolean, customType, date, doublePrecision, index, integer, jsonb, numeric, pgTable, primaryKey, real, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { branches, users } from './core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })
const created = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

// HR (migration 0131): employees (a panel login + an HR profile), staff attendance from the card readers and the kiosk,
// leaves, tasks and weekly reports. Times of day are India time, "HH:MM" (shifts) or "HH:MM:SS" (check-in / out).

// A branch's HR rules. No row: Sunday off, 12 paid leaves a year.
export const hrSettings = pgTable('hr_settings', {
  branchId: uuid('branch_id').primaryKey().references(() => branches.id, { onDelete: 'cascade' }),
  weeklyOff: smallint('weekly_off').array().notNull().default(sql`'{0}'::smallint[]`), // 0 = Sunday … 6 = Saturday
  paidLeavesYear: numeric('paid_leaves_year', { precision: 5, scale: 1, mode: 'number' }).notNull().default(12),
  graceMins: smallint('grace_mins').notNull().default(0), // a check-in at most this late is On time (migration 0137)
  // the branch's location: a card tap is confirmed from the phone within this radius (migration 0141); no location = not asked
  geoLat: doublePrecision('geo_lat'),
  geoLng: doublePrecision('geo_lng'),
  geoRadiusM: integer('geo_radius_m').notNull().default(150),
  attendanceFrom: date('attendance_from'), // head office reset the attendance: days before it are not counted (0146)
  leavesFrom: date('leaves_from'), // leave balances count leaves from this day (Settings -> Reset, 0151)
  reportsFrom: date('reports_from'), // weekly reports before this day are not overdue (0151)
  shortLeaveHours: numeric('short_leave_hours', { precision: 4, scale: 1, mode: 'number' }).notNull().default(2), // short leave hours a month (0152)
  leaveRecommenders: text('leave_recommenders').array().notNull().default(sql`'{counselor,academic_manager}'::text[]`), // roles that allow a leave before HR (0139)
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// Holidays: a branch's own, or every branch's (branch_id null, head office).
export const hrHolidays = pgTable('hr_holidays', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
  day: date('day').notNull(),
  name: text('name').notNull(),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
}, (t) => [uniqueIndex('hr_holidays_uq').on(sql`coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)`, t.day)])

// Season timings (0191): office hours that repeat every year between two month-days ("04-01" to "10-31"; may run over
// the new year), a branch's own or every branch's (branch_id null). The shift of each employee who follows seasons.
export const hrSeasons = pgTable('hr_seasons', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  fromMd: text('from_md').notNull(), // "MM-DD"
  toMd: text('to_md').notNull(),
  shiftStart: text('shift_start').notNull(),
  shiftEnd: text('shift_end').notNull(),
  breakStart: text('break_start'),
  breakEnd: text('break_end'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
}, (t) => [index('hr_seasons_branch_idx').on(t.branchId)])

// The HR profile of an employee. Every employee is a panel login (users); the profile adds the code, card and shift.
export const hrEmployees = pgTable('hr_employees', {
  userId: uuid('user_id').primaryKey().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  empCode: text('emp_code').notNull(), // e.g. EMP001: typed at the kiosk
  cardUid: text('card_uid'), // RFID card, upper-case hex; null = no card
  designation: text('designation'),
  department: text('department'),
  joiningDate: date('joining_date'),
  shiftStart: text('shift_start').notNull().default('09:00'),
  shiftEnd: text('shift_end').notNull().default('18:00'),
  // free time inside the shift (0180), e.g. shift 09:00-20:00 with 16:00-18:00 free = works 9-4 and 6-8; null = none
  breakStart: text('break_start'),
  breakEnd: text('break_end'),
  paidLeavesYear: numeric('paid_leaves_year', { precision: 5, scale: 1, mode: 'number' }), // null = the branch's
  // employment (migration 0136): an exit date in the past takes them out of attendance from the day after
  probationEnd: date('probation_end'),
  confirmedOn: date('confirmed_on'),
  exitDate: date('exit_date'),
  exitReason: text('exit_reason'),
  headOffice: boolean('head_office').notNull().default(false), // under head office: leaves, corrections and pay are head office's (0139)
  attendanceMode: text('attendance_mode').notNull().default('both'), // card | face | both (0144)
  monthlyPaidLeaves: numeric('monthly_paid_leaves', { precision: 4, scale: 1, mode: 'number' }), // earned each month, carried, reset after 31 March; null = yearly (0144)
  isManager: boolean('is_manager').notNull().default(false), // gives tasks to everyone of the branch (0144)
  isActive: boolean('is_active').notNull().default(true),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  shortLeaveHours: numeric('short_leave_hours', { precision: 4, scale: 1, mode: 'number' }), // own short leave hours a month; null: the branch's (0152)
  followSeason: boolean('follow_season').notNull().default(true), // the branch's season timings are their shift (0191)
}, (t) => [
  uniqueIndex('hr_employees_code_uq').on(sql`lower(emp_code)`),
  uniqueIndex('hr_employees_card_uq').on(t.cardUid).where(sql`card_uid IS NOT NULL`),
  index('hr_employees_branch_idx').on(t.branchId),
])

// A different shift on one day (one row per employee per day).
export const hrShiftDays = pgTable('hr_shift_days', {
  userId: uuid('user_id').notNull().references(() => hrEmployees.userId, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  day: date('day').notNull(),
  shiftStart: text('shift_start').notNull(),
  shiftEnd: text('shift_end').notNull(),
  breakStart: text('break_start'), // that day's free time (0180); null = none that day
  breakEnd: text('break_end'),
}, (t) => [primaryKey({ columns: [t.userId, t.day] })])

// The kiosk's pictures, taken at check-in / check-out.
export const hrAttendancePhotos = pgTable('hr_attendance_photos', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  mime: text('mime').notNull(),
  data: bytea('data').notNull(),
  takenAt: timestamp('taken_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('hr_attendance_photos_user_idx').on(t.userId)])

// One row per employee per day. source: reader | kiosk | manual (staff typed it) | edit (times changed by an admin) | face (the branch tablet) | phone (My HR on their own phone, 0154).
export const hrAttendance = pgTable('hr_attendance', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  day: date('day').notNull(),
  checkIn: text('check_in'), // HH:MM:SS India time
  checkOut: text('check_out'),
  inSource: text('in_source'),
  outSource: text('out_source'),
  inReaderId: uuid('in_reader_id'),
  outReaderId: uuid('out_reader_id'),
  inLat: doublePrecision('in_lat'),
  inLng: doublePrecision('in_lng'),
  outLat: doublePrecision('out_lat'),
  outLng: doublePrecision('out_lng'),
  inPhotoId: uuid('in_photo_id').references(() => hrAttendancePhotos.id),
  outPhotoId: uuid('out_photo_id').references(() => hrAttendancePhotos.id),
  // Present by decision on a leave / absent day (HR with "Mark present", or head office), always with the reason.
  markedPresent: boolean('marked_present').notNull().default(false),
  presentReason: text('present_reason'),
  presentBy: uuid('present_by').references(() => users.id),
  // the last change of the times by an admin, and why
  editedBy: uuid('edited_by').references(() => users.id),
  editedAt: timestamp('edited_at', { withTimezone: true }),
  editReason: text('edit_reason'),
  // a card tap waits for the phone's "I am at the branch" until confirmBy (migration 0141); a face check-in's match
  inConfirmBy: timestamp('in_confirm_by', { withTimezone: true }),
  inConfirmedAt: timestamp('in_confirmed_at', { withTimezone: true }),
  outConfirmBy: timestamp('out_confirm_by', { withTimezone: true }),
  outConfirmedAt: timestamp('out_confirmed_at', { withTimezone: true }),
  /** 0161: the employee checked in from home (Work from Home) */
  wfh: boolean('wfh').notNull().default(false),
  inFaceDistance: real('in_face_distance'),
  outFaceDistance: real('out_face_distance'),
  inDeviceId: uuid('in_device_id'),
  outDeviceId: uuid('out_device_id'),
  // a shift with free time (0180): out for the free time and back in (HH:MM:SS India time), how and where
  breakOut: text('break_out'),
  breakIn: text('break_in'),
  breakOutSource: text('break_out_source'),
  breakInSource: text('break_in_source'),
  breakOutLat: doublePrecision('break_out_lat'),
  breakOutLng: doublePrecision('break_out_lng'),
  breakInLat: doublePrecision('break_in_lat'),
  breakInLng: doublePrecision('break_in_lng'),
  breakOutPhotoId: uuid('break_out_photo_id').references(() => hrAttendancePhotos.id),
  breakInPhotoId: uuid('break_in_photo_id').references(() => hrAttendancePhotos.id),
  // the employee's own remark with each tap (0181), e.g. travelling; with one they may mark from outside the branch
  inRemark: text('in_remark'),
  outRemark: text('out_remark'),
  breakOutRemark: text('break_out_remark'),
  breakInRemark: text('break_in_remark'),
  createdAt: created(),
}, (t) => [uniqueIndex('hr_attendance_user_day_uq').on(t.userId, t.day), index('hr_attendance_branch_day_idx').on(t.branchId, t.day)])

// ESP32 card readers. Each one signs up by itself (Pending) and gets a secret it keeps; staff approve it for a branch.
export const hrReaders = pgTable('hr_readers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  branchId: uuid('branch_id').references(() => branches.id), // set when approved
  tokenHash: text('token_hash').notNull(), // sha256 of the reader's secret
  status: text('status').notNull().default('pending'), // pending | approved | revoked
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  approvedBy: uuid('approved_by').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  lastIp: text('last_ip'),
}, (t) => [uniqueIndex('hr_readers_token_uq').on(t.tokenHash)])

// Cards tapped on an approved reader that belong to nobody yet: listed live so HR can assign them.
export const hrUnknownCards = pgTable('hr_unknown_cards', {
  cardUid: text('card_uid').primaryKey(),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
  readerId: uuid('reader_id').references(() => hrReaders.id, { onDelete: 'set null' }),
  readerName: text('reader_name'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
})

// Leave types (migration 0135): every branch's (branch_id null) and a branch's own. days_a_year null = no limit.
export const hrLeaveTypes = pgTable('hr_leave_types', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  name: text('name').notNull(),
  paid: boolean('paid').notNull().default(true),
  daysAYear: numeric('days_a_year', { precision: 5, scale: 1, mode: 'number' }),
  carryForward: boolean('carry_forward').notNull().default(false),
  carryMax: numeric('carry_max', { precision: 5, scale: 1, mode: 'number' }),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('hr_leave_types_key_uq').on(sql`coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)`, t.key)])

// Leave applications. days: working days covered (weekly off and holidays not counted), 0.5 for a half day.
export const hrLeaves = pgTable('hr_leaves', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  fromDay: date('from_day').notNull(),
  toDay: date('to_day').notNull(),
  halfDay: boolean('half_day').notNull().default(false),
  kind: text('kind').notNull().default('paid'), // paid | unpaid (follows the type)
  leaveTypeId: uuid('leave_type_id').notNull().references(() => hrLeaveTypes.id),
  days: numeric('days', { precision: 5, scale: 1, mode: 'number' }).notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('pending'), // pending | approved | rejected | cancelled
  recommendRoles: text('recommend_roles').array().notNull().default(sql`'{}'::text[]`), // roles that must allow before HR decides (0139)
  appliedBy: uuid('applied_by').references(() => users.id),
  appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
  decidedBy: uuid('decided_by').references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionNote: text('decision_note'),
  hours: numeric('hours', { precision: 3, scale: 1, mode: 'number' }), // a special leave of some hours on one day (days 0) (0144)
}, (t) => [index('hr_leaves_user_idx').on(t.userId, t.fromDay), index('hr_leaves_branch_idx').on(t.branchId, t.status), index('hr_leaves_type_idx').on(t.leaveTypeId)])

// An employee's own days a year of a leave type (null = the type's), and the days used this leave year (April to
// March) before they were added here (0144).
export const hrEmployeeLeaveDays = pgTable('hr_employee_leave_days', {
  userId: uuid('user_id').notNull().references(() => hrEmployees.userId, { onDelete: 'cascade' }),
  leaveTypeId: uuid('leave_type_id').notNull().references(() => hrLeaveTypes.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  daysAYear: numeric('days_a_year', { precision: 5, scale: 1, mode: 'number' }),
  usedBefore: numeric('used_before', { precision: 5, scale: 1, mode: 'number' }).notNull().default(0),
  usedBeforeYear: integer('used_before_year'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.leaveTypeId] }), index('hr_employee_leave_days_branch_idx').on(t.branchId)])

// The task chart: giver may give tasks to receiver.
export const taskGivers = pgTable('task_givers', {
  giverId: uuid('giver_id').notNull().references(() => users.id),
  receiverId: uuid('receiver_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
}, (t) => [primaryKey({ columns: [t.giverId, t.receiverId] }), index('task_givers_branch_idx').on(t.branchId)])

export const tasks = pgTable('tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').notNull().references(() => branches.id), // the receiver's branch
  title: text('title').notNull(),
  details: text('details'),
  assignedBy: uuid('assigned_by').notNull().references(() => users.id),
  assignedTo: uuid('assigned_to').notNull().references(() => users.id),
  dueOn: date('due_on'),
  priority: text('priority').notNull().default('normal'), // low | normal | high | urgent
  status: text('status').notNull().default('open'), // open | in_progress | done | cancelled
  createdAt: created(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  doneAt: timestamp('done_at', { withTimezone: true }),
  // 0148: once | daily (a daily update every working day, until untilOn); a link; one task to many (groupId: each their
  // own; team: done together, the others in task_members); "Need help" asked of the giver
  kind: text('kind').notNull().default('once'),
  untilOn: date('until_on'),
  link: text('link'),
  groupId: uuid('group_id'),
  team: boolean('team').notNull().default(false),
  helpAt: timestamp('help_at', { withTimezone: true }),
  helpNote: text('help_note'),
  helpBy: uuid('help_by').references(() => users.id),
}, (t) => [index('tasks_to_idx').on(t.assignedTo, t.status), index('tasks_by_idx').on(t.assignedBy), index('tasks_branch_idx').on(t.branchId, t.status), index('tasks_group_idx').on(t.groupId)])

export const taskMembers = pgTable('task_members', {
  taskId: uuid('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
}, (t) => [primaryKey({ columns: [t.taskId, t.userId] }), index('task_members_user_idx').on(t.userId)])

export const taskDays = pgTable('task_days', {
  taskId: uuid('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  day: date('day').notNull(),
  note: text('note').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.taskId, t.userId, t.day] })])

export const taskFiles = pgTable('task_files', {
  id: uuid('id').primaryKey().defaultRandom(),
  taskId: uuid('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  data: bytea('data').notNull(),
  /** 0159: a voice note's length in seconds, as recorded */
  voiceSecs: integer('voice_secs'),
  createdAt: created(),
}, (t) => [index('task_files_task_idx').on(t.taskId)])

export const taskComments = pgTable('task_comments', {
  id: uuid('id').primaryKey().defaultRandom(),
  taskId: uuid('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  body: text('body').notNull(),
  createdAt: created(),
}, (t) => [index('task_comments_task_idx').on(t.taskId)])

// One report per person per week (week_start = that week's Monday).
export const weeklyReports = pgTable('weekly_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  weekStart: date('week_start').notNull(),
  done: text('done').notNull(),
  nextPlan: text('next_plan'),
  blockers: text('blockers'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  reviewedBy: uuid('reviewed_by').references(() => users.id),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  reviewNote: text('review_note'),
  selfRating: smallint('self_rating'), // 1-5, the employee's own view of the week (migration 0138)
  highlight: text('highlight'), // their win of the week
}, (t) => [uniqueIndex('weekly_reports_user_week_uq').on(t.userId, t.weekStart), index('weekly_reports_branch_week_idx').on(t.branchId, t.weekStart)])

// The manager's part of a week (migration 0138): rating, what went well, what to improve, goals; draft until shared;
// the employee acknowledges a shared one (with a reply).
export const weeklyReviews = pgTable('weekly_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  weekStart: date('week_start').notNull(),
  reviewerId: uuid('reviewer_id').notNull().references(() => users.id),
  rating: smallint('rating'),
  wentWell: text('went_well'),
  toImprove: text('to_improve'),
  goalsNext: text('goals_next'),
  status: text('status').notNull().default('draft'), // draft | shared
  sharedAt: timestamp('shared_at', { withTimezone: true }),
  ackAt: timestamp('ack_at', { withTimezone: true }),
  employeeReply: text('employee_reply'),
  createdAt: created(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('weekly_reviews_user_week_uq').on(t.userId, t.weekStart), index('weekly_reviews_branch_week_idx').on(t.branchId, t.weekStart)])

// Attendance corrections asked for by the employee (migration 0134): approved -> the day's times are written.
export const hrCorrections = pgTable('hr_corrections', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  day: date('day').notNull(),
  checkIn: text('check_in'),
  checkOut: text('check_out'),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('pending'), // pending | approved | rejected | cancelled
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  decidedBy: uuid('decided_by').references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionNote: text('decision_note'),
}, (t) => [uniqueIndex('hr_corrections_open_uq').on(t.userId, t.day).where(sql`status = 'pending'`), index('hr_corrections_branch_idx').on(t.branchId, t.status)])

// Personal details of an employee (migration 0136): only the person and "See personal details" (staff:pii) see them.
export const hrEmployeePersonal = pgTable('hr_employee_personal', {
  userId: uuid('user_id').primaryKey().references(() => hrEmployees.userId, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  dateOfBirth: date('date_of_birth'),
  gender: text('gender'), // female | male | other
  bloodGroup: text('blood_group'),
  address: text('address'),
  emergencyName: text('emergency_name'),
  emergencyPhone: text('emergency_phone'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// An employee's documents (offer letter, ID, certificates): kept in the database; same visibility as personal details.
export const hrEmployeeFiles = pgTable('hr_employee_files', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => hrEmployees.userId, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  label: text('label').notNull(),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  data: bytea('data').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => users.id),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('hr_employee_files_user_idx').on(t.userId)])

// Payroll (migration 0137). Money in paise. A salary per employee (earnings + fixed monthly deductions).
export const hrSalaries = pgTable('hr_salaries', {
  userId: uuid('user_id').primaryKey().references(() => hrEmployees.userId, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  basic: integer('basic').notNull().default(0),
  hra: integer('hra').notNull().default(0),
  allowances: integer('allowances').notNull().default(0),
  conveyance: integer('conveyance').notNull().default(0), // 0142
  fuel: integer('fuel').notNull().default(0), // fuel allowance (0142)
  pf: integer('pf').notNull().default(0),
  esi: integer('esi').notNull().default(0),
  profTax: integer('prof_tax').notNull().default(0),
  tds: integer('tds').notNull().default(0),
  payMode: text('pay_mode').notNull().default('bank'), // cash | bank | upi | cheque: "Mode" on the slip (0142)
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('hr_salaries_branch_idx').on(t.branchId)])

// A branch's payroll rules. No row: a day's pay = the month's salary / the days of that month; late days don't cut pay.
export const hrPayrollSettings = pgTable('hr_payroll_settings', {
  branchId: uuid('branch_id').primaryKey().references(() => branches.id, { onDelete: 'cascade' }),
  payDays: text('pay_days').notNull().default('calendar'), // calendar | fixed30
  latesPerHalfDay: smallint('lates_per_half_day').notNull().default(0), // every N late days = half a day's pay; 0 = off
  companyId: uuid('company_id'), // the letter company whose letterhead the slips print on; null: the default one (0142)
  stamp: bytea('stamp'), // the stamp (with signature) at the slip's foot; null: the company's stamp
  stampMime: text('stamp_mime'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// A branch's late deduction rules (0145): minutes late (after the grace) from..to (null = and more) and what it costs:
// nothing, half a day, a full day, some minutes' pay, or the minutes late. user_ids empty = everyone of the branch.
export const hrLateRules = pgTable('hr_late_rules', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
  fromMins: smallint('from_mins').notNull(),
  toMins: smallint('to_mins'),
  deduct: boolean('deduct').notNull().default(true),
  cut: text('cut').notNull().default('half_day'), // half_day | full_day | minutes | late_minutes
  cutMinutes: smallint('cut_minutes'),
  userIds: uuid('user_ids').array().notNull().default(sql`'{}'::uuid[]`),
  sortOrder: smallint('sort_order').notNull().default(0),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('hr_late_rules_branch_idx').on(t.branchId)])

// A month's payroll of a branch: a draft (made from attendance, adjusted), then locked (payslips released).
export const hrPayrollRuns = pgTable('hr_payroll_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  month: text('month').notNull(), // YYYY-MM
  status: text('status').notNull().default('draft'), // draft | locked
  scope: text('scope').notNull().default('branch'), // branch: its staff | head: the employees under head office (0139)
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  lockedBy: uuid('locked_by').references(() => users.id),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
}, (t) => [uniqueIndex('hr_payroll_runs_month_uq').on(t.branchId, t.month, t.scope)])

const days1 = (n: string) => numeric(n, { precision: 5, scale: 1, mode: 'number' })
const days2 = (n: string) => numeric(n, { precision: 6, scale: 2, mode: 'number' }) // a late cut of some minutes is a part of a day (0145)
export const hrPayslips = pgTable('hr_payslips', {
  id: uuid('id').primaryKey().defaultRandom(),
  runId: uuid('run_id').notNull().references(() => hrPayrollRuns.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  month: text('month').notNull(),
  released: boolean('released').notNull().default(false),
  head: boolean('head').notNull().default(false), // of an employee under head office: head office's alone (0139)
  empCode: text('emp_code').notNull(),
  name: text('name').notNull(),
  designation: text('designation'),
  department: text('department'),
  monthDays: smallint('month_days').notNull(),
  paidDays: days2('paid_days').notNull(),
  lopDays: days2('lop_days').notNull(),
  presentDays: days1('present_days').notNull().default(0),
  absentDays: days1('absent_days').notNull().default(0),
  unpaidLeaveDays: days1('unpaid_leave_days').notNull().default(0),
  paidLeaveDays: days1('paid_leave_days').notNull().default(0),
  halfDays: smallint('half_days').notNull().default(0),
  shortDays: smallint('short_days').notNull().default(0),
  lateDays: smallint('late_days').notNull().default(0),
  lateLopDays: days2('late_lop_days').notNull().default(0),
  notEmployedDays: smallint('not_employed_days').notNull().default(0),
  noCheckoutDays: smallint('no_checkout_days').notNull().default(0),
  basic: integer('basic').notNull(),
  hra: integer('hra').notNull(),
  allowances: integer('allowances').notNull(),
  conveyance: integer('conveyance').notNull().default(0),
  fuel: integer('fuel').notNull().default(0),
  gross: integer('gross').notNull(),
  earnedBasic: integer('earned_basic').notNull(),
  earnedHra: integer('earned_hra').notNull(),
  earnedAllowances: integer('earned_allowances').notNull(),
  earnedConveyance: integer('earned_conveyance').notNull().default(0),
  earnedFuel: integer('earned_fuel').notNull().default(0),
  earned: integer('earned').notNull(),
  lopAmount: integer('lop_amount').notNull(),
  bonus: integer('bonus').notNull().default(0),
  pf: integer('pf').notNull(),
  esi: integer('esi').notNull(),
  profTax: integer('prof_tax').notNull(),
  tds: integer('tds').notNull(),
  otherDeduction: integer('other_deduction').notNull().default(0),
  adjustNote: text('adjust_note'),
  netPay: integer('net_pay').notNull(),
  payMode: text('pay_mode').notNull().default('bank'),
  joiningDate: date('joining_date'),
  location: text('location'), // the branch's city (or name) that month

  createdAt: created(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('hr_payslips_run_user_uq').on(t.runId, t.userId), index('hr_payslips_user_idx').on(t.userId, t.month)])

// The word of each role in the leave chain (migration 0139): allow / not allow, before HR decides. Never shown to the
// one on leave.
export const hrLeaveRecommendations = pgTable('hr_leave_recommendations', {
  id: uuid('id').primaryKey().defaultRandom(),
  leaveId: uuid('leave_id').notNull().references(() => hrLeaves.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  leaveUserId: uuid('leave_user_id').notNull().references(() => users.id),
  roleKey: text('role_key').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  decision: text('decision').notNull(), // allow | deny
  note: text('note'),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('hr_leave_recommendations_uq').on(t.leaveId, t.roleKey)])

// Team groups (migration 0140): a branch's groups of people with a lead; "All members" is built in, never stored.
export const hrGroups = pgTable('hr_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  leadId: uuid('lead_id').references(() => users.id),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: created(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('hr_groups_name_uq').on(t.branchId, sql`lower(name)`)])

export const hrGroupMembers = pgTable('hr_group_members', {
  groupId: uuid('group_id').notNull().references(() => hrGroups.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index('hr_group_members_user_idx').on(t.userId)])

// Branch tablets for face attendance (migration 0141): asked for from the tablet, approved by head office.
export const hrKioskDevices = pgTable('hr_kiosk_devices', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  code: text('code').notNull(),
  tokenHash: text('token_hash').notNull(),
  status: text('status').notNull().default('pending'), // pending | approved | revoked
  userAgent: text('user_agent'),
  requestedBy: uuid('requested_by').references(() => users.id),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  approvedBy: uuid('approved_by').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  userId: uuid('user_id').references(() => users.id), // its own login, made when head office accepts it (0143)
  requestedIp: text('requested_ip'),
}, (t) => [uniqueIndex('hr_kiosk_devices_token_uq').on(t.tokenHash), index('hr_kiosk_devices_branch_idx').on(t.branchId)])

// An employee's enrolled face: only its numbers (128 per look), never a photo; read on the server's own connection only.
export const hrFaceProfiles = pgTable('hr_face_profiles', {
  userId: uuid('user_id').primaryKey().references(() => hrEmployees.userId, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  descriptors: jsonb('descriptors').$type<number[][]>().notNull(),
  // looks learnt from strong matches since enrolling (the last 6; 0147)
  learned: jsonb('learned').$type<number[][]>().notNull().default([]),
  consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
  enrolledBy: uuid('enrolled_by').references(() => users.id),
  deviceId: uuid('device_id').references(() => hrKioskDevices.id, { onDelete: 'set null' }),
  enrolledAt: timestamp('enrolled_at', { withTimezone: true }).notNull().defaultNow(),
})

// Short leave taken at the tablet (0152): out at out_at for `hours`, back at back_at (the next face scan that day).
export const hrShortLeaves = pgTable('hr_short_leaves', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  day: date('day').notNull(),
  hours: numeric('hours', { precision: 3, scale: 1, mode: 'number' }).notNull(),
  outAt: timestamp('out_at', { withTimezone: true }).notNull(),
  backAt: timestamp('back_at', { withTimezone: true }),
  outDevice: uuid('out_device'),
  backDevice: uuid('back_device'),
  leaveId: uuid('leave_id').references(() => hrLeaves.id, { onDelete: 'set null' }),
  /** 0158: the branch tablet, or their own login (phone / computer) */
  via: text('via').notNull().default('tablet'),
  outLat: doublePrecision('out_lat'), outLng: doublePrecision('out_lng'), backLat: doublePrecision('back_lat'), backLng: doublePrecision('back_lng'),
  /** 0160: the picture taken on "I am back" (own login) */
  backPhotoId: uuid('back_photo_id').references(() => hrAttendancePhotos.id),
  createdAt: created(),
}, (t) => [index('hr_short_leaves_user_day_idx').on(t.userId, t.day), index('hr_short_leaves_branch_day_idx').on(t.branchId, t.day)])
