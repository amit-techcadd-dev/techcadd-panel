import { sql } from 'drizzle-orm'
import { bigint, boolean, customType, date, index, integer, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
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
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, () => [uniqueIndex('b2b_partners_email_uq').on(sql`lower(email)`)])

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
