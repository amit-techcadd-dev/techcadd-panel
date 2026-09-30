import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { branches } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

export const createBranchInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, 'Code: 2-6 letters/digits, e.g. LDH'),
  name: z.string().trim().min(2).max(100),
  gstin: z.string().trim().max(20).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
})
export type CreateBranchInput = z.infer<typeof createBranchInput>

export async function listBranches(tx: Tx) {
  return tx.select().from(branches).where(eq(branches.isActive, true)).orderBy(asc(branches.name))
}

export async function createBranch(tx: Tx, actor: Actor, raw: CreateBranchInput) {
  assertCan(actor.role, 'create', 'branch')
  const input = createBranchInput.parse(raw)
  const [b] = await tx.insert(branches).values(input).returning()
  await audit(tx, actor, { action: 'create', entity: 'branch', entityId: b.id, after: input })
  return b
}
