import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { codeForCity, nextFreeCode } from '@/lib/branch-code'
import { branches } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

// The code is not an input: it is generated from the city (lib/branch-code.ts). No GST is charged, so no GSTIN.
export const createBranchInput = z.object({
  city: z.string().trim().min(2, 'City is required').max(60).regex(/[A-Za-z]{2}/, 'Enter the city name'),
  name: z.string().trim().max(100).optional().nullable(), // defaults to "Techcadd <City>"
  address: z.string().trim().max(300).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
})
export type CreateBranchInput = z.input<typeof createBranchInput>

export async function listBranches(tx: Tx) {
  return tx.select().from(branches).where(eq(branches.isActive, true)).orderBy(asc(branches.name))
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase())

export async function createBranch(tx: Tx, actor: Actor, raw: CreateBranchInput) {
  assertCan(actor.role, 'create', 'branch')
  const input = createBranchInput.parse(raw)
  const city = titleCase(input.city.replace(/\s+/g, ' '))
  const base = codeForCity(city)
  if (!base) throw new Error('Enter the city name')
  const taken = (await tx.select({ code: branches.code }).from(branches)).map((b) => b.code) // includes inactive: codes are never reused
  const code = nextFreeCode(base, taken)
  const values = { code, city, name: input.name || `Techcadd ${city}`, address: input.address || null, phone: input.phone || null }
  const [b] = await tx.insert(branches).values(values).returning()
  await audit(tx, actor, { action: 'create', entity: 'branch', entityId: b.id, after: values })
  return b
}
