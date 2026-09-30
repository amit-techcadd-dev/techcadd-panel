// Read side of the catalogs (P3): every dropdown in the UI comes from here.
import { asc, eq } from 'drizzle-orm'
import { courses, departments, lookups } from '@/lib/db/schema'
import type { Tx } from '@/lib/db/withTenant'

export type Catalogs = {
  departments: { id: string; name: string }[]
  courses: { id: string; title: string; departmentId: string }[]
  sources: { id: string; value: string }[]
  classModes: { id: string; value: string }[]
  occupationTypes: { id: string; value: string }[]
  notJoinedReasons: { id: string; value: string }[]
  paymentModes: { id: string; value: string }[]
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
  }
}
