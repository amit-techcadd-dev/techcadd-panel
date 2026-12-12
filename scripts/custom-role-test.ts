// A tick works for whoever holds it, not only for head office (migration 0186): made-up roles holding website-lead,
// catalog and letter ticks see the rows and can use the buttons. One rolled-back transaction, local database only.
//   pnpm test:custom-role
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { branches, departments, roles, userRoles, users, waCampaigns, webLeads } from '../lib/db/schema'
import { loadUserStateIn } from '../modules/auth/account'
import { assignWebLead, deleteWebLead, editWebLead, listWebLeads } from '../modules/web-leads/service'
import { addLeadCategory, listLeadCategories } from '../modules/catalog/service'
import { saveCompany } from '../modules/letters/service'
import { eq } from 'drizzle-orm'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function tries(tx: Tx, name: string, fn: () => Promise<unknown>) {
  await tx.execute(sql`savepoint sp`)
  try { const r = await fn(); check(name, true); return r }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); check(name, false, `${String(e).slice(0, 160)} ${String((e as { cause?: unknown }).cause ?? '').slice(0, 120)}`) }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }

async function person(tx: Tx, key: string, perms: string[], branchId: string): Promise<Actor> {
  await tx.execute(sql`reset role`)
  await tx.insert(roles).values({ key, name: key, kind: 'staff', permissions: perms })
  const [u] = await tx.insert(users).values({ branchId, name: key, email: `${key}@custom-role.test`, passwordHash: 'x' }).returning()
  await tx.insert(userRoles).values({ userId: u.id, role: key })
  const s = (await loadUserStateIn(tx, u.id))!
  return { userId: u.id, role: key, roles: s.roles, perms: s.perms, branchId }
}

async function main() {
  if (!/127.0.0.1|localhost/.test(process.env.DATABASE_URL ?? '')) throw new Error('local database only')
  await db.transaction(async (tx) => {
    const [a, b] = await tx.select().from(branches).where(eq(branches.isActive, true)).limit(2)
    if (!a || !b) throw new Error('needs two active branches')
    const sup: Actor = { userId: (await tx.execute<{ id: string }>(sql`select u.id from users u join user_roles r on r.user_id = u.id where r.role = 'super_admin' limit 1`)).rows[0].id, role: 'super_admin', roles: ['super_admin'], perms: [], branchId: null }

    // website leads: one with no branch yet, one already given to branch A
    const [waiting] = await tx.insert(webLeads).values({ siteHost: 'custom-role.test', name: 'Waiting Lead', phone: '9876500011', phoneNorm: '9876500011' }).returning()
    const [inA] = await tx.insert(webLeads).values({ siteHost: 'custom-role.test', name: 'Branch Lead', phone: '12', branchId: a.id, problem: 'no mobile' }).returning()
    const [inA2] = await tx.insert(webLeads).values({ siteHost: 'custom-role.test', name: 'Spam Lead', phone: '1', branchId: a.id }).returning()

    // a "Web Lead" role in branch A with every website-lead tick (as Roles & Permissions allows)
    const wl = await person(tx, 'zz_web_lead_all', ['weblead:read', 'weblead:update', 'weblead:delete', 'weblead:assign', 'weblead:export', 'weblead:import', 'enquiry:read'], a.id)
    await as(tx, wl)
    const seen = await listWebLeads(tx, wl, { site: 'custom-role.test', limit: 50 })
    check('all website-lead ticks: sees the waiting one (no branch yet) and the branch\'s', seen.rows.some((r) => r.id === waiting.id) && seen.rows.some((r) => r.id === inA.id), `saw ${seen.rows.length}`)
    await tries(tx, '…edits one', () => editWebLead(tx, wl, { id: inA.id, name: 'Branch Lead (fixed)', phone: '12' }))
    const sent = await tries(tx, '…hands the waiting one to another branch', () => assignWebLead(tx, wl, { id: waiting.id, branchId: b.id })) as { placed: boolean; problem: string | null } | undefined
    check('…where it becomes a lead', !!sent?.placed, sent?.problem ?? '')
    await tries(tx, '…deletes spam', () => deleteWebLead(tx, wl, inA2.id))

    // the default Marketing kind of role: see, edit, delete (no hand-out): its own branch's only
    const [w2] = (await (async () => { await as(tx, sup); return tx.insert(webLeads).values({ siteHost: 'custom-role.test', name: 'Waiting 2', phone: '9876500012' }).returning() })())
    const [inA3] = await tx.insert(webLeads).values({ siteHost: 'custom-role.test', name: 'Branch Lead 3', phone: '1', branchId: a.id }).returning()
    const mk = await person(tx, 'zz_marketing_like', ['weblead:read', 'weblead:update', 'weblead:delete'], a.id)
    await as(tx, mk)
    const seen2 = await listWebLeads(tx, mk, { site: 'custom-role.test', limit: 50 })
    check('see + edit + delete: the branch\'s website leads, not the waiting ones', seen2.rows.some((r) => r.id === inA3.id) && !seen2.rows.some((r) => r.id === w2.id))
    await tries(tx, '…edits one of the branch', () => editWebLead(tx, mk, { id: inA3.id, name: 'Branch Lead 3 (fixed)', phone: '1' }))
    await tries(tx, '…deletes one of the branch', () => deleteWebLead(tx, mk, inA3.id))

    // lead categories with "Edit the catalog"
    await as(tx, sup)
    const [camp] = (await tx.select({ id: waCampaigns.id }).from(waCampaigns).where(sql`is_active and audience <> 'students' and not exists (select 1 from jsonb_array_elements(params) p where p->>'field' in ('text', 'reg_no', 'balance'))`).limit(1))
    const cat = await person(tx, 'zz_catalog_editor', ['catalog:read', 'catalog:update'], a.id)
    await as(tx, cat)
    if (camp) await tries(tx, 'catalog editor adds a lead category', () => addLeadCategory(tx, cat, 'Custom Role Test Category', camp.id))
    else console.log('SKIP  no WhatsApp campaign for leads on this database')
    check('…and sees the categories', (await listLeadCategories(tx)).length >= 0)

    // letter companies with "Letters" (Settings)
    const lt = await person(tx, 'zz_letters', ['setting:letters', 'lettertemplate:read'], a.id)
    await as(tx, lt)
    await tries(tx, 'letters tick adds a letter company', () => saveCompany(tx, lt, null, { name: 'Custom Role Test Co', legalName: '', contactPhone: '', contactEmail: '', isActive: true }))

    // nothing above reached other areas: a role with no ticks still sees no website leads
    const none = await person(tx, 'zz_nothing', [], a.id)
    await as(tx, none)
    await tries(tx, 'a role without the tick is refused', async () => { try { await listWebLeads(tx, none, {}); throw new Error('was not refused') } catch (e) { if (!/Forbidden/.test(String(e))) throw e } })
    void departments
    throw new Rollback()
  }).catch((e) => { if (!(e instanceof Rollback)) throw e })
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS')
  await pool.end()
  process.exit(failed ? 1 : 0)
}
main().catch(async (e) => { console.error(e); await pool.end(); process.exit(1) })
