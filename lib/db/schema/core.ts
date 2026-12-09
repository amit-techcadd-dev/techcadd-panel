import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  type AnyPgColumn,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

/** Binary data (signature images), stored in the database so a redeploy cannot lose it. */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

export const lookupKindEnum = pgEnum('lookup_kind', [
  'enquiry_source',
  'qualification',
  'payment_mode',
  'class_mode',
  'occupation_type',
  'not_joined_reason',
  'disposition',
])

const id = () => uuid('id').primaryKey().defaultRandom()
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const deletedAt = () => timestamp('deleted_at', { withTimezone: true })

// ---- Branches -------------------------------------------------------------
export const branches = pgTable(
  'branches',
  {
    id: id(),
    code: text('code').notNull(), // e.g. LDH — generated from the city, used in every generated number
    name: text('name').notNull(),
    city: text('city'),
    state: text('state'),
    pincode: text('pincode'),
    email: text('email'), // the branch's own address: its admin login is created for it and login details are mailed to it
    certCode: text('cert_code'), // printed in certificate numbers, e.g. CERT-<certCode>-2026-0001
    regFormat: text('reg_format'), // registration number format, e.g. TCD/4002/{n}; null = REG-{yyyy}-{code}-{nnnn} (lib/numbering.ts)
    status: text('status').notNull().default('setup'), // setup -> active: nobody of the branch can sign in until it is activated
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    gstin: text('gstin'),
    address: text('address'),
    phone: text('phone'),
    websiteUrl: text('website_url'), // the branch's own website (e.g. a techcadd-<city> site): its form leads come to this branch
    websiteHost: text('website_host'), // websiteUrl's host without www., which is what incoming leads are matched on
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('branches_code_uq').on(t.code), uniqueIndex('branches_cert_code_uq').on(t.certCode), uniqueIndex('branches_website_host_uq').on(t.websiteHost).where(sql`website_host IS NOT NULL`)],
)

// A branch's websites (one or more): leads from any of their forms come to the branch. The first is branches.website_*.
export const branchWebsites = pgTable(
  'branch_websites',
  {
    host: text('host').primaryKey(),
    branchId: uuid('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    sort: smallint('sort').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('branch_websites_branch_idx').on(t.branchId, t.sort)],
)

// ---- Users ----------------------------------------------------------------
export const users = pgTable(
  'users',
  {
    id: id(),
    branchId: uuid('branch_id').references(() => branches.id), // NULL only for super_admin
    name: text('name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    passwordHash: text('password_hash').notNull(),
    mustChangePassword: boolean('must_change_password').notNull().default(false), // forced on first login and after an admin reset
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }).notNull().defaultNow(), // sessions issued before this are void
    twoFactorEmail: boolean('two_factor_email').notNull().default(false), // sign-in also asks for a code e-mailed to the person
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }), // null = never signed in (activation mails them their login)
    branchMade: boolean('branch_made').notNull().default(false), // made by branch staff: the branch may change it; otherwise head office's
    isStudent: boolean('is_student').notNull().default(false), // a student portal login: may share its e-mail with one staff login (0156)
    onlineBranchIds: uuid('online_branch_ids').array().notNull().default(sql`'{}'::uuid[]`), // an Online Academic Manager's branches; empty = every branch (0179)
    createdAt: createdAt(),
    deletedAt: deletedAt(),
    deletedBy: uuid('deleted_by').references((): AnyPgColumn => users.id),
  },
  (t) => [uniqueIndex('users_email_uq').on(sql`lower(${t.email})`, t.isStudent).where(sql`deleted_at IS NULL`), index('users_branch_idx').on(t.branchId)],
)

// Roles are data: a super admin creates roles and edits their permissions (lib/auth/permissions.ts has the catalog
// and the defaults). kind: super = everything everywhere; student = portal only; staff = listed permissions in their branch.
export const roles = pgTable('roles', {
  key: text('key').primaryKey(), // e.g. counselor, telecaller, or a custom key
  name: text('name').notNull(),
  description: text('description'),
  kind: text('kind').notNull().default('staff'), // super | staff | student
  locked: boolean('locked').notNull().default(false), // super_admin and student cannot be edited
  permissions: text('permissions').array().notNull().default([]), // "resource:action"
  isSystem: boolean('is_system').notNull().default(false),
  noBranch: boolean('no_branch').notNull().default(false), // works for the whole institute: a login with only such roles needs no branch
  leadSources: uuid('lead_sources').array(), // which leads it sees by source (null = all); policy lead_sources (migration 0130l)
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// A person can hold several roles (e.g. counselor + telecaller + branch head); permissions are the union.
export const userRoles = pgTable(
  'user_roles',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role').notNull().references(() => roles.key, { onUpdate: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
)

// The OTHER branches a staff member also serves (users.branchId is their home branch). Head office decides.
export const userBranches = pgTable(
  'user_branches',
  {
    userId: uuid('user_id').notNull().references(() => users.id),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    access: text('access').notNull().default('own'), // own: only their own work in this branch; full: as their role allows
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.branchId] }), index('user_branches_branch_idx').on(t.branchId)],
)

// ---- Catalogs (SSOT for every dropdown) -----------------------------------
export const departments = pgTable(
  'departments',
  {
    id: id(),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    // As a course category: a remark, its head (the instructor whose signature goes on certificates), and approval:
    // head office adds approved ones; a branch admin asks for one (pending) and head office approves it.
    remark: text('remark'),
    headName: text('head_name'),
    headSignature: bytea('head_signature'),
    headSignatureMime: text('head_signature_mime'), // image/png | image/jpeg
    status: text('status').notNull().default('approved'), // approved | pending | rejected
    requestedBy: uuid('requested_by').references(() => users.id),
    requestedBranchId: uuid('requested_branch_id').references(() => branches.id),
    requestedAt: timestamp('requested_at', { withTimezone: true }),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
  },
  (t) => [uniqueIndex('departments_name_uq').on(t.name)],
)

export const courses = pgTable(
  'courses',
  {
    id: id(),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id),
    title: text('title').notNull(),
    baseFee: integer('base_fee').notNull().default(0), // paise
    durationWeeks: integer('duration_weeks'), // the length in weeks, for the class schedule (worked out from the two below when set)
    // the length as head office states it ("3 months", "45 days", "120 hours"): what the certificate prints (migration 0126)
    durationValue: integer('duration_value'),
    durationUnit: text('duration_unit').$type<'hours' | 'days' | 'weeks' | 'months'>(),
    mergedInto: uuid('merged_into').references((): AnyPgColumn => courses.id), // a duplicate merged into this course (switched off)
    isActive: boolean('is_active').notNull().default(true),
    deletedAt: deletedAt(), // in the Recycle Bin (hidden from the course lists)
    deletedBy: uuid('deleted_by').references(() => users.id),
    skills: text('skills'), // tools / skills taught, for {{skills}} in internship letters
    // head office adds approved courses; a branch admin adds one (pending) and head office approves it
    status: text('status').notNull().default('approved'), // approved | pending | rejected
    requestedBy: uuid('requested_by').references(() => users.id),
    requestedBranchId: uuid('requested_branch_id').references(() => branches.id),
    requestedAt: timestamp('requested_at', { withTimezone: true }),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
  },
  (t) => [uniqueIndex('courses_dept_title_uq').on(t.departmentId, t.title).where(sql`deleted_at IS NULL`), // a deleted course frees its name
    check('courses_duration_ck', sql`(duration_value IS NULL AND duration_unit IS NULL) OR (duration_value > 0 AND duration_unit IN ('hours', 'days', 'weeks', 'months'))`)],
)

export const lookups = pgTable(
  'lookups',
  {
    id: id(),
    kind: lookupKindEnum('kind').notNull(),
    value: text('value').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [uniqueIndex('lookups_kind_value_uq').on(t.kind, t.value)],
)

// Lead categories: head office keeps this list (Settings); set on random calls, leads and visited enquiries.
// Names are unique ignoring case (index lead_categories_name_uq in migration 0037).
export const leadCategories = pgTable('lead_categories', {
  id: id(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  campaignId: uuid('campaign_id'), // the AiSensy campaign (wa_campaigns) sent to whoever is put in this category (migration 0130d)
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
},
  (t) => [uniqueIndex('lead_categories_name_uq').on(sql`lower(name)`)])

// ---- Rules as config (global default when branch_id IS NULL) --------------
export const settings = pgTable(
  'settings',
  {
    id: id(),
    branchId: uuid('branch_id').references(() => branches.id),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
  },
  (t) => [unique('settings_scope_key_uq').on(t.branchId, t.key).nullsNotDistinct()],
)

// ---- Numbering + audit ----------------------------------------------------
export const numberSequences = pgTable(
  'number_sequences',
  {
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id),
    kind: text('kind').notNull(), // ENQ | REG | RCP | CERT
    period: text('period').notNull(), // '2026' or FY '2026-27'
    lastValue: integer('last_value').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.kind, t.period] })],
)

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id),
    branchId: uuid('branch_id').references(() => branches.id),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    ip: text('ip'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_entity_idx').on(t.entity, t.entityId), index('audit_branch_at_idx').on(t.branchId, t.at), index('audit_logs_user_idx').on(t.userId)],
)

export type Role = string // a roles.key
