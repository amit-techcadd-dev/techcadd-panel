import { sql } from 'drizzle-orm'
import { bigint, boolean, customType, date, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { branches, users } from './core'
import { enquiries } from './admissions'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

// B2B partners and what they send and earn (migration 0116).
export const b2bPartners = pgTable('b2b_partners', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessName: text('business_name').notNull(),
  contactPerson: text('contact_person').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  address: text('address'),
  city: text('city'),
  state: text('state'),
  gstNo: text('gst_no'),
  notes: text('notes'),
  commissionPct: numeric('commission_pct', { precision: 5, scale: 2 }), // none: the default (Settings → B2B)
  userId: uuid('user_id').unique('b2b_partners_user_id_key').references(() => users.id),
  isActive: boolean('is_active').notNull().default(true),
  // the partner's code in their public links /refer/<code> (lead form) and /refer/<code>/register (migration 0194)
  refCode: text('ref_code').notNull().default(sql`lower(substr(md5(random()::text || clock_timestamp()::text), 1, 10))`),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('b2b_partners_email_uq').on(sql`lower(email)`), uniqueIndex('b2b_partners_ref_code_uq').on(t.refCode)])

export const b2bLeads = pgTable('b2b_leads', {
  id: uuid('id').primaryKey().defaultRandom(),
  partnerId: uuid('partner_id').notNull().references(() => b2bPartners.id),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  phoneNorm: text('phone_norm').notNull(),
  email: text('email'),
  course: text('course'),
  qualification: text('qualification'),
  location: text('location'),
  remarks: text('remarks'),
  commissionPct: numeric('commission_pct', { precision: 5, scale: 2 }).notNull(),
  branchId: uuid('branch_id').references(() => branches.id),
  enquiryId: uuid('enquiry_id').references(() => enquiries.id),
  placedBy: uuid('placed_by').references(() => users.id),
  placedAt: timestamp('placed_at', { withTimezone: true }),
  rejectedReason: text('rejected_reason'),
  kind: text('kind').notNull().default('lead'), // lead | registration (the whole registration form was filled in: details)
  details: jsonb('details'),
  via: text('via').notNull().default('portal'), // portal | upload | link
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('b2b_leads_partner_phone_uq').on(t.partnerId, t.phoneNorm), index('b2b_leads_waiting_idx').on(t.createdAt).where(sql`enquiry_id IS NULL`)])

export const b2bPayouts = pgTable('b2b_payouts', {
  id: uuid('id').primaryKey().defaultRandom(),
  partnerId: uuid('partner_id').notNull().references(() => b2bPartners.id),
  amount: bigint('amount', { mode: 'number' }).notNull(), // paise
  forMonth: text('for_month').notNull(), // YYYY-MM
  paidOn: date('paid_on').notNull(),
  mode: text('mode'),
  txnRef: text('txn_ref'),
  note: text('note'),
  proofName: text('proof_name'),
  proofMime: text('proof_mime'),
  proofSize: integer('proof_size'),
  proof: bytea('proof'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('b2b_payouts_partner_idx').on(t.partnerId, t.paidOn)])

// The fee structure the institute gives one partner (a PDF or a Word file); a Word file's text and tables are read once
// into blocks so the partner portal shows them as tables (migration 0194).
export const b2bFeeSheets = pgTable('b2b_fee_sheets', {
  partnerId: uuid('partner_id').primaryKey().references(() => b2bPartners.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  data: bytea('data').notNull(),
  blocks: jsonb('blocks'),
  uploadedBy: uuid('uploaded_by').references(() => users.id),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
})
