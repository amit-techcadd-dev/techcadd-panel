import { revalidatePath } from 'next/cache'
import { sql } from 'drizzle-orm'
import { getActor } from '@/lib/auth/current'
import { withSystem } from '@/lib/db/withTenant'
import { readSheet } from '@/lib/import/workbook'
import { partnerHeaderKey } from '@/lib/import/partner-leads'
import { addPartnerLead, partnerOf, type B2bLeadInput } from "@/modules/b2b/service"

export const dynamic = 'force-dynamic'
const MAX = 5 * 1024 * 1024
class CheckOnly extends Error {}

// A partner uploads a sheet of leads (multipart: file, check=1 to only check). Every row in its own savepoint; a check
// tries every row and then takes it all back.
export async function POST(req: Request) {
  const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  if (Number(req.headers.get('content-length') ?? Infinity) > MAX + 64 * 1024) return Response.json({ ok: false, error: 'The file must be 5 MB or smaller' }, { status: 413 })
  const { session } = await getActor()
  if (session.role !== 'b2b_partner') return Response.json({ ok: false, error: 'Not allowed' }, { status: 403 })
  const partner = await partnerOf(session.userId)
  if (!partner) return Response.json({ ok: false, error: 'Your partner account is switched off' }, { status: 403 })
  try {
    const fd = await req.formData()
    const file = fd.get('file')
    if (!(file instanceof File) || !file.size) return Response.json({ ok: false, error: 'Choose the filled-in file' }, { status: 400 })
    const sheet = readSheet(Buffer.from(await file.arrayBuffer()))
    const keys = (sheet[0] ?? []).map((h) => partnerHeaderKey(String(h ?? '')))
    if (!keys.includes('name') || !keys.includes('phone')) return Response.json({ ok: false, error: 'The file needs the columns Name and Phone: download the sample and keep its headers' }, { status: 400 })
    const check = fd.get('check') === '1'
    const rep = { checkOnly: check, total: 0, created: 0, skipped: 0, rejects: [] as { line: number; name: string; reason: string }[] }
    await withSystem(async (tx) => {
      await tx.execute(sql`savepoint all_rows`)
      for (let i = 1; i < sheet.length; i++) {
        const r: Record<string, string> = {}
        keys.forEach((k, j) => { if (k) r[k] = String(sheet[i]?.[j] ?? '').trim() })
        const filled = Object.values(r).filter(Boolean)
        if (!filled.length || filled.every((v) => /^e\.g\./i.test(v))) continue // an empty line, or the sample's example
        rep.total++
        await tx.execute(sql`savepoint one_row`)
        try {
          rep[await addPartnerLead(tx, partner, r as B2bLeadInput, 'upload')]++
          await tx.execute(sql`release savepoint one_row`)
        } catch (e) {
          await tx.execute(sql`rollback to savepoint one_row`)
          const zod = (e as { issues?: { message: string }[] }).issues
          rep.rejects.push({ line: i + 1, name: r.name ?? '', reason: zod ? zod.map((z) => z.message).join('; ') : e instanceof Error ? e.message : String(e) })
        }
      }
      if (check) await tx.execute(sql`rollback to savepoint all_rows`)
    }).catch((e) => { if (!(e instanceof CheckOnly)) throw e })
    if (!check && rep.created) { revalidatePath('/partner'); revalidatePath('/b2b') }
    return Response.json({ ok: true, report: rep })
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : 'The file could not be read' }, { status: 400 })
  }
}
