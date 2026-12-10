// Old System Import, one run: the steps the panel's /api/import-old and the staff app's /api/app/staff/import-old both
// take, so they cannot drift apart. Each route checks who may call it and how big the upload is; this reads the form
// and runs the import (modules/import/oldsystem.ts).
// multipart: branchId, registrations (<branch>_registration.csv), fees (fee.csv), map (optional "course_type,department"),
// commit=1 to keep the data (else a dry run: everything happens and is rolled back, the report says what would happen).
import 'server-only'
import { revalidatePath } from 'next/cache'
import { sql } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { dropCache } from '@/lib/cache'
import { db } from '@/lib/db/client'
import { applyTenant, type Actor } from '@/lib/db/withTenant'
import { DEFAULT_DEPT_MAP, importOldFees, importOldRegistrations, type OldReport } from './oldsystem'
import { parseCsv } from './legacy'

/** The most one upload may weigh (the shared fee table of every branch is the big one). */
export const OLD_IMPORT_MAX_BYTES = 40 * 1024 * 1024

class DryRun extends Error {}

/** Runs the import from the form. Throws an Error with a message for the person when the form is not right. */
export async function runOldImport(actor: Actor, fd: FormData): Promise<{ commit: boolean; reports: OldReport[] }> {
  const branchId = String(fd.get('branchId') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(branchId)) throw new Error('Pick the branch')
  const text = async (k: string) => { const f = fd.get(k); return f instanceof File && f.size ? (await f.text()).replace(/^﻿/, '') : null }
  const [regs, fees, mapText] = [await text('registrations'), await text('fees'), await text('map')]
  if (!regs && !fees) throw new Error('Add the registration file, the fee file, or both')
  const commit = fd.get('commit') === '1'
  const deptMap = mapText ? { ...DEFAULT_DEPT_MAP, ...Object.fromEntries(parseCsv(mapText).map((r) => [Object.values(r)[0], Object.values(r)[1]])) } : undefined
  // head office acting in the chosen branch: the import runs under the database's rules for that branch
  const as: Actor = { ...actor, branchId }
  const reports: OldReport[] = []
  try {
    await db.transaction(async (tx) => {
      await applyTenant(tx, as)
      const [b] = (await tx.execute<{ id: string }>(sql`select id from branches where id = ${branchId}::uuid`)).rows
      if (!b) throw new Error('That branch does not exist')
      // the students first, then their payments
      if (regs) reports.push(await importOldRegistrations(tx, as, parseCsv(regs), deptMap))
      if (fees) reports.push(await importOldFees(tx, as, parseCsv(fees)))
      if (commit) await audit(tx, as, { action: 'import_old_system', entity: 'branch', entityId: branchId, after: reports.map((r) => ({ kind: r.kind, total: r.total, created: r.created, skipped: r.skipped, rejected: r.rejects.length })) })
      if (!commit) throw new DryRun()
    })
  } catch (e) {
    if (!(e instanceof DryRun)) throw e
  }
  if (commit) { dropCache(); revalidatePath('/', 'layout') } // this transaction skips withTenant, which empties the cache after a write
  return { commit, reports }
}
