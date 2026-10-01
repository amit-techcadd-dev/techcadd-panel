// Import existing records (Excel -> CSV) into one branch. DRY RUN by default: everything happens inside one
// transaction that is rolled back, and you get a report plus a rejects file. Add --commit to keep the data.
//
//   pnpm import:legacy --branch LDH --as admin@techcadd.com --enquiries enq.csv --registrations reg.csv [--commit]
//
// Templates with every column: import-templates/*.csv. Targets the database in .env.local unless DATABASE_URL
// is already set in the environment (e.g. production through an SSH tunnel, see DEPLOY.md §9).
import { readFileSync, writeFileSync } from 'fs'
import { eq } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, userRoles, users } from '../lib/db/schema'
import { applyTenant, type Actor } from '../lib/db/withTenant'
import { importEnquiries, importRegistrations, parseCsv, type ImportReport } from '../modules/import/legacy'

const args = process.argv.slice(2)
const arg = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const commit = args.includes('--commit')
class DryRun extends Error {}

async function main() {
  const code = arg('branch'), email = arg('as'), enqFile = arg('enquiries'), regFile = arg('registrations')
  if (!code || !email || (!enqFile && !regFile)) {
    console.error('usage: pnpm import:legacy --branch CODE --as super-admin@email [--enquiries file.csv] [--registrations file.csv] [--commit]')
    process.exit(2)
  }
  const [branch] = await db.select().from(branches).where(eq(branches.code, code))
  if (!branch) throw new Error(`No branch with code ${code}`)
  const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase()))
  const roles = user ? (await db.select().from(userRoles).where(eq(userRoles.userId, user.id))).map((r) => r.role) : []
  if (!user || !roles.includes('super_admin')) throw new Error(`${email} must be an existing super admin (imports are recorded under this user)`)
  const actor: Actor = { userId: user.id, role: 'super_admin', branchId: branch.id }

  console.log(`${commit ? 'IMPORTING' : 'DRY RUN (nothing is saved; add --commit to save)'} into ${branch.code} · ${branch.name}`)
  const reports: ImportReport[] = []
  try {
    await db.transaction(async (tx) => {
      await applyTenant(tx, actor)
      // Enquiries first, so a registration of the same phone reuses the person they created.
      if (enqFile) reports.push(await importEnquiries(tx, actor, parseCsv(readFileSync(enqFile, 'utf8'))))
      if (regFile) reports.push(await importRegistrations(tx, actor, parseCsv(readFileSync(regFile, 'utf8'))))
      if (!commit) throw new DryRun()
    })
  } catch (e) {
    if (!(e instanceof DryRun)) throw e
  }

  const rejects: string[] = ['file,line,key,reason']
  for (const r of reports) {
    console.log(`\n${r.kind}: ${r.total} rows · ${r.created} ${commit ? 'created' : 'would be created'} · ${r.skipped} already imported · ${r.rejects.length} rejected`)
    for (const x of r.rejects.slice(0, 20)) console.log(`  line ${x.line} (${x.key}): ${x.reason}`)
    if (r.rejects.length > 20) console.log(`  ... ${r.rejects.length - 20} more`)
    for (const x of r.rejects) rejects.push([r.kind, x.line, x.key, x.reason].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
  }
  if (rejects.length > 1) {
    const out = arg('rejects') ?? `import-rejects-${code}.csv`
    writeFileSync(out, rejects.join('\n') + '\n')
    console.log(`\nRejected rows written to ${out}. Fix them in the sheet and run again: rows already imported are skipped.`)
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 }).finally(() => pool.end())
