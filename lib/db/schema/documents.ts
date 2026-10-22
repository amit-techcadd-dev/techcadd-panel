import { sql } from 'drizzle-orm'
import { customType, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { branches, users } from './core'
import { registrations } from './registrations'
import { payments } from './fees'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

// Files attached to a registration (photo, ID proof, marksheets...). Stored in the database on purpose:
// the app container's disk is rebuilt on every deploy, and this way the daily DB backup covers them too.
export const registrationDocuments = pgTable(
  'registration_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    registrationId: uuid('registration_id').notNull().references(() => registrations.id),
    kind: text('kind').notNull(), // photo | id_proof | marksheet | payment_proof | other
    paymentId: uuid('payment_id').references(() => payments.id), // payment_proof only: the payment it proves
    fileName: text('file_name').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    data: bytea('data').notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
    // ID proof: what the Aadhaar card check found (modules/people/aadhaar-card.ts); acceptedBy = staff kept it although it did not match
    idCheck: jsonb('id_check').$type<{ status: 'verified' | 'mismatch' | 'unreadable'; cardName: string | null; problems: string[]; acceptedBy?: string }>(),
  },
  (t) => [index('registration_documents_reg_idx').on(t.registrationId, t.uploadedAt), index('registration_documents_payment_idx').on(t.paymentId).where(sql`payment_id IS NOT NULL`)],
)
