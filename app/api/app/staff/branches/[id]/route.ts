import { branchSetupAction, regNumberingAction, removeBranchAction, updateBranchAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const urls = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean) : [])

// Staff app → Branches → a branch (as the panel's branch page): its setup checklist (details, counselor, accountant),
// whether it is ready to activate, its team (own and shared from other branches, signed in or not) — branchSetupAction —
// and how it numbers its registrations (regNumberingAction; null when this person may not see it).
export const GET = staffRoute<{ id: string }>('Branches', async ({ params }) => {
  const [setup, numbering] = await Promise.all([branchSetupAction(params.id), regNumberingAction(params.id)])
  return plain({ setup: unwrap(setup), numbering: numbering.ok ? numbering.data ?? null : null })
})

// Staff app → Branches → save the branch's details (updateBranchAction): { name, address, state, pincode, phone, email,
// certCode, websiteUrls: [...] }. The city and code stay as they are.
export const PATCH = staffRoute<{ id: string }>('Branches', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await updateBranchAction({
    id: params.id, name: text(b.name), address: text(b.address), state: text(b.state), pincode: text(b.pincode), phone: text(b.phone), email: text(b.email),
    certCode: text(b.certCode) || null, websiteUrls: urls(b.websiteUrls),
  })) ?? null
})

// Staff app → Branches → remove a branch (head office; removeBranchAction, as the panel's Delete).
export const DELETE = staffRoute<{ id: string }>('Branches', async ({ params }) => unwrap(await removeBranchAction(params.id)) ?? null)
