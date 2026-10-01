// Registration documents. Branch scope and student isolation are enforced by RLS; this layer adds roles,
// a size cap, and a content check (the file's own bytes decide its type, never the name or browser-sent type).
import { createHash } from 'crypto'
import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { registrationDocuments, registrations } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

import { DOC_KINDS, type DocKind, type DocumentRow } from './kinds'

export { DOC_KINDS }
export const MAX_DOC_BYTES = 5 * 1024 * 1024

/** Detects the real file type from its first bytes. Only these four are accepted. */
export function sniffMime(b: Buffer): string | null {
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return null
}

const uploadInput = z.object({
  registrationId: z.string().uuid(),
  kind: z.enum(Object.keys(DOC_KINDS) as [DocKind, ...DocKind[]]),
  fileName: z.string().trim().min(1).max(200),
})

export async function uploadDocument(tx: Tx, actor: Actor, raw: { registrationId: string; kind: string; fileName: string; bytes: Buffer }) {
  assertCan(actor.role, 'update', 'registration')
  const input = uploadInput.parse(raw)
  const bytes = raw.bytes
  if (!bytes.length) throw new Error('The file is empty')
  if (bytes.length > MAX_DOC_BYTES) throw new Error('Files must be 5 MB or smaller')
  const mime = sniffMime(bytes)
  if (!mime) throw new Error('Only PDF, JPG, PNG or WebP files can be uploaded')
  const [reg] = await tx.select({ id: registrations.id, branchId: registrations.branchId }).from(registrations).where(eq(registrations.id, input.registrationId))
  if (!reg) throw new Error('Registration not found')
  const fileName = input.fileName.replace(/[\/\r\n"]/g, '_')
  const [doc] = await tx.insert(registrationDocuments).values({
    branchId: reg.branchId, registrationId: reg.id, kind: input.kind, fileName, mime, sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'), data: bytes, uploadedBy: actor.userId,
  }).returning({ id: registrationDocuments.id })
  await audit(tx, actor, { action: 'create', entity: 'document', entityId: doc.id, after: { registrationId: reg.id, kind: input.kind, fileName, mime, sizeBytes: bytes.length } })
  return doc
}

export async function listDocuments(tx: Tx, actor: Actor, registrationId: string): Promise<DocumentRow[]> {
  assertCan(actor.role, 'read', 'registration')
  const rows = await tx.select({
    id: registrationDocuments.id, kind: registrationDocuments.kind, fileName: registrationDocuments.fileName, mime: registrationDocuments.mime,
    sizeBytes: registrationDocuments.sizeBytes, uploadedAt: registrationDocuments.uploadedAt, uploadedBy: registrationDocuments.uploadedBy,
  }).from(registrationDocuments).where(eq(registrationDocuments.registrationId, registrationId)).orderBy(desc(registrationDocuments.uploadedAt))
  return rows.map((r) => ({ ...r, kind: r.kind as DocKind, uploadedAt: r.uploadedAt.toISOString() }))
}

/** The file itself, for download. Not found = not visible to this actor (other branch / not theirs). */
export async function getDocument(tx: Tx, actor: Actor, id: string) {
  assertCan(actor.role, 'read', 'registration')
  if (!z.string().uuid().safeParse(id).success) return null
  const [d] = await tx.select().from(registrationDocuments).where(eq(registrationDocuments.id, id))
  return d ?? null
}

export async function deleteDocument(tx: Tx, actor: Actor, id: string) {
  assertCan(actor.role, 'update', 'registration')
  const [d] = await tx.delete(registrationDocuments).where(eq(registrationDocuments.id, id))
    .returning({ id: registrationDocuments.id, registrationId: registrationDocuments.registrationId, fileName: registrationDocuments.fileName, sha256: registrationDocuments.sha256 })
  if (!d) throw new Error('Document not found')
  await audit(tx, actor, { action: 'delete', entity: 'document', entityId: d.id, before: { registrationId: d.registrationId, fileName: d.fileName, sha256: d.sha256 } })
}
