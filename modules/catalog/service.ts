// Read side of the catalogs (P3): every dropdown in the UI comes from here.
import { asc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { courses, departments, leadCategories, lookups } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

export type Catalogs = {
  departments: { id: string; name: string }[]
  courses: { id: string; title: string; departmentId: string }[]
  sources: { id: string; value: string }[]
  classModes: { id: string; value: string }[]
  occupationTypes: { id: string; value: string }[]
  notJoinedReasons: { id: string; value: string }[]
  paymentModes: { id: string; value: string }[]
  /** Lead categories in use (head office keeps the list in Settings). */
  leadCategories: { id: string; value: string }[]
  /** Every branch (names only), for "which branch is the lead interested in". */
  branches: { id: string; code: string; name: string }[]
}

export async function loadCatalogs(tx: Tx): Promise<Catalogs> {
  const all = await tx.select().from(lookups).where(eq(lookups.isActive, true)).orderBy(asc(lookups.sortOrder))
  const of = (kind: string) => all.filter((l) => l.kind === kind).map((l) => ({ id: l.id, value: l.value }))
  return {
    departments: (await tx.select().from(departments).where(eq(departments.isActive, true)).orderBy(asc(departments.sortOrder))).map((d) => ({ id: d.id, name: d.name })),
    courses: (await tx.select().from(courses).where(eq(courses.isActive, true)).orderBy(asc(courses.title))).map((c) => ({ id: c.id, title: c.title, departmentId: c.departmentId })),
    sources: of('enquiry_source'),
    classModes: of('class_mode'),
    occupationTypes: of('occupation_type'),
    notJoinedReasons: of('not_joined_reason'),
    paymentModes: of('payment_mode'),
    leadCategories: (await tx.select().from(leadCategories).where(eq(leadCategories.isActive, true)).orderBy(asc(leadCategories.sortOrder), asc(leadCategories.name))).map((c) => ({ id: c.id, value: c.name })),
    branches: (await tx.execute<{ id: string; code: string; name: string }>(sql`select id, code, name from branch_options()`)).rows.map((b) => ({ id: b.id, code: b.code, name: b.name })),
  }
}

export const createCourseInput = z.object({
  departmentId: z.string().uuid(),
  title: z.string().trim().min(2).max(120),
  baseFee: z.number().int().nonnegative(), // paise
  durationWeeks: z.number().int().positive().optional().nullable(),
})
export type CreateCourseInput = z.infer<typeof createCourseInput>

export async function createCourse(tx: Tx, actor: Actor, raw: CreateCourseInput) {
  assertCan(actor, 'create', 'catalog')
  const input = createCourseInput.parse(raw)
  const [c] = await tx.insert(courses).values(input).returning()
  await audit(tx, actor, { action: 'create', entity: 'course', entityId: c.id, after: input })
  return c
}

export async function listCourses(tx: Tx) {
  const rows = await tx
    .select({ id: courses.id, title: courses.title, baseFee: courses.baseFee, durationWeeks: courses.durationWeeks, department: departments.name })
    .from(courses)
    .innerJoin(departments, eq(departments.id, courses.departmentId))
    .where(eq(courses.isActive, true))
    .orderBy(asc(departments.name), asc(courses.title))
  return rows
}

export type LeadCategoryRow = { id: string; name: string; isActive: boolean }

/** Every lead category, including the ones switched off (for the Settings screen). */
export async function listLeadCategories(tx: Tx): Promise<LeadCategoryRow[]> {
  return tx.select({ id: leadCategories.id, name: leadCategories.name, isActive: leadCategories.isActive }).from(leadCategories).orderBy(asc(leadCategories.sortOrder), asc(leadCategories.name))
}

/** Add a lead category. A name that was switched off earlier is switched back on instead of being added twice. */
export async function addLeadCategory(tx: Tx, actor: Actor, rawName: string) {
  assertCan(actor, 'update', 'catalog')
  const name = z.string().trim().min(2, 'Type the category name').max(60).parse(rawName)
  const [dup] = await tx.select().from(leadCategories).where(sql`lower(${leadCategories.name}) = lower(${name})`)
  if (dup?.isActive) throw new Error('This category already exists')
  if (dup) {
    await tx.update(leadCategories).set({ isActive: true }).where(eq(leadCategories.id, dup.id))
    return dup.id
  }
  const [{ n }] = await tx.select({ n: sql<number>`coalesce(max(${leadCategories.sortOrder}), 0)::int` }).from(leadCategories)
  const [c] = await tx.insert(leadCategories).values({ name, sortOrder: n + 1 }).returning()
  await audit(tx, actor, { action: 'create', entity: 'lead_category', entityId: c.id, after: { name } })
  return c.id
}

/** Rename a category, or switch it off/on. Switched off = no longer offered; records that already carry it keep it. */
export async function updateLeadCategory(tx: Tx, actor: Actor, raw: { id: string; name?: string; isActive?: boolean }) {
  assertCan(actor, 'update', 'catalog')
  const input = z.object({ id: z.string().uuid(), name: z.string().trim().min(2).max(60).optional(), isActive: z.boolean().optional() }).parse(raw)
  const [before] = await tx.select().from(leadCategories).where(eq(leadCategories.id, input.id))
  if (!before) throw new Error('Category not found')
  if (input.name) {
    const [dup] = await tx.select().from(leadCategories).where(sql`lower(${leadCategories.name}) = lower(${input.name}) and ${leadCategories.id} <> ${input.id}`)
    if (dup) throw new Error('Another category already has this name')
  }
  const after = { name: input.name ?? before.name, isActive: input.isActive ?? before.isActive }
  await tx.update(leadCategories).set(after).where(eq(leadCategories.id, input.id))
  await audit(tx, actor, { action: 'update', entity: 'lead_category', entityId: input.id, before: { name: before.name, isActive: before.isActive }, after })
}
