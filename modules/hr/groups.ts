// Team groups (migration 0140): HR ("Team groups", staff:members) makes groups of a branch's people with a lead;
// "All members" (every employee of the branch) is built in. Everyone of the branch sees the groups. My HR shows each
// person their teams and who of them is off (names and days only, through hr_branch_off()). Weekly Reports and Leaves
// filter by group (groupMemberIds).
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { hrEmployees, hrGroupMembers, hrGroups } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { weekStartOf } from './days'

const UUID = /^[0-9a-f-]{36}$/i
/** The built-in group of every employee of the branch. */
export const ALL_MEMBERS = 'all'

export type Person = { userId: string; name: string; empCode: string; designation: string | null; department: string | null }
export type Group = { id: string; name: string; description: string | null; leadId: string | null; leadName: string | null; members: Person[]; builtIn: boolean }

const branchOf = (actor: Actor) => { if (!actor.branchId) throw new Error('Pick a branch first'); return actor.branchId }

/** The branch's active employees (the "All members" group). */
async function branchPeople(tx: Tx, branchId: string): Promise<Person[]> {
  const res = await tx.execute<{ user_id: string; name: string; emp_code: string; designation: string | null; department: string | null }>(sql`
    select e.user_id, u.name, e.emp_code, e.designation, e.department from hr_employees e join users u on u.id = e.user_id
    where e.branch_id = ${branchId} and e.is_active and u.is_active and u.deleted_at is null
      and (e.exit_date is null or e.exit_date >= ${todayIST()}::date) order by u.name`)
  return res.rows.map((r) => ({ userId: r.user_id, name: r.name, empCode: r.emp_code, designation: r.designation, department: r.department }))
}

/** "All members" first, then the branch's groups with their members (only people still working there). */
export async function listGroups(tx: Tx, actor: Actor): Promise<Group[]> {
  const branchId = branchOf(actor)
  const people = await branchPeople(tx, branchId)
  const byId = new Map(people.map((p) => [p.userId, p]))
  const groups = await tx.select().from(hrGroups).where(eq(hrGroups.branchId, branchId)).orderBy(hrGroups.name)
  const members = groups.length ? await tx.select().from(hrGroupMembers).where(inArray(hrGroupMembers.groupId, groups.map((g) => g.id))) : []
  return [
    { id: ALL_MEMBERS, name: 'All members', description: 'Every employee of the branch (built in).', leadId: null, leadName: null, members: people, builtIn: true },
    ...groups.map((g) => ({
      id: g.id, name: g.name, description: g.description, leadId: g.leadId, leadName: g.leadId ? byId.get(g.leadId)?.name ?? null : null, builtIn: false,
      members: members.filter((m) => m.groupId === g.id).map((m) => byId.get(m.userId)).filter((p): p is Person => !!p).sort((a, b) => a.name.localeCompare(b.name)),
    })),
  ]
}

/** The members of a group (null = everyone: "All members" or no group picked). */
export async function groupMemberIds(tx: Tx, groupId: string | null | undefined): Promise<Set<string> | null> {
  if (!groupId || groupId === ALL_MEMBERS || !UUID.test(groupId)) return null
  return new Set((await tx.select({ u: hrGroupMembers.userId }).from(hrGroupMembers).where(eq(hrGroupMembers.groupId, groupId))).map((r) => r.u))
}

const groupInput = z.object({
  id: z.string().regex(UUID).optional().nullable(),
  name: z.string().trim().min(2, 'Name the group (at least 2 letters)').max(60),
  description: z.string().trim().max(300).optional().nullable().transform((v) => v || null),
  leadId: z.string().regex(UUID).optional().nullable().or(z.literal('')).transform((v) => v || null),
  members: z.array(z.string().regex(UUID)).max(500),
})
export type GroupInput = z.input<typeof groupInput>

/** Makes or changes a group (staff:members): its name, lead and members - people of the branch only; the lead is a member. */
export async function saveGroup(tx: Tx, actor: Actor, raw: GroupInput) {
  assertCan(actor, 'members', 'staff')
  const v = groupInput.parse(raw)
  const branchId = branchOf(actor)
  const ok = new Set((await branchPeople(tx, branchId)).map((p) => p.userId))
  const members = [...new Set([...v.members, ...(v.leadId ? [v.leadId] : [])])]
  const stranger = members.find((m) => !ok.has(m))
  if (stranger) throw new Error('Only working employees of this branch can be in its groups')
  const vals = { name: v.name, description: v.description, leadId: v.leadId, updatedAt: new Date() }
  let id = v.id ?? null
  try {
    if (id) {
      const [u] = await tx.update(hrGroups).set(vals).where(and(eq(hrGroups.id, id), eq(hrGroups.branchId, branchId))).returning({ id: hrGroups.id })
      if (!u) throw new Error('Group not found')
      await tx.delete(hrGroupMembers).where(eq(hrGroupMembers.groupId, id))
    } else {
      id = (await tx.insert(hrGroups).values({ ...vals, branchId, createdBy: actor.userId }).returning({ id: hrGroups.id }))[0].id
    }
  } catch (e) {
    if (/hr_groups_name_uq/.test(String(e) + String((e as { cause?: unknown }).cause ?? ''))) throw new Error(`There is already a group “${v.name}”`)
    throw e
  }
  if (members.length) await tx.insert(hrGroupMembers).values(members.map((userId) => ({ groupId: id!, userId, branchId })))
  await audit(tx, actor, { action: v.id ? 'update' : 'create', entity: 'hr_group', entityId: id!, after: { name: v.name, lead: v.leadId, members: members.length } })
  return { id: id! }
}

export async function deleteGroup(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'members', 'staff')
  if (!UUID.test(id)) throw new Error('Group not found')
  const [d] = await tx.delete(hrGroups).where(and(eq(hrGroups.id, id), eq(hrGroups.branchId, branchOf(actor)))).returning({ name: hrGroups.name })
  if (!d) throw new Error('Group not found')
  await audit(tx, actor, { action: 'delete', entity: 'hr_group', entityId: id, before: { name: d.name } })
}

export type MyTeam = { id: string; name: string; leadName: string | null; size: number; members: string[]; offToday: string[]; offThisWeek: { name: string; days: string[] }[] }

/** My HR: the person's teams (their groups, then All members) and who of each is off today and this week. */
export async function myTeams(tx: Tx, actor: Actor): Promise<MyTeam[]> {
  if (!actor.branchId) return []
  const [me] = await tx.select({ u: hrEmployees.userId }).from(hrEmployees).where(eq(hrEmployees.userId, actor.userId))
  if (!me) return []
  const groups = await listGroups(tx, actor)
  const today = todayIST(), mon = weekStartOf(today)
  const sun = new Date(Date.parse(`${mon}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10)
  const off = (await tx.execute<{ user_id: string; name: string; day: string; half_day: boolean }>(sql`select user_id, name, day::text, half_day from hr_branch_off(${mon}::date, ${sun}::date)`)).rows
  return groups.filter((g) => g.builtIn || g.members.some((m) => m.userId === actor.userId)).sort((a, b) => Number(a.builtIn) - Number(b.builtIn)).map((g) => {
    const ids = new Set(g.members.map((m) => m.userId))
    const mine = off.filter((o) => ids.has(o.user_id) && o.user_id !== actor.userId)
    const week = new Map<string, string[]>()
    for (const o of mine) week.set(o.name, [...(week.get(o.name) ?? []), `${o.day}${o.half_day ? ' (½)' : ''}`])
    return {
      id: g.id, name: g.name, leadName: g.leadName, size: g.members.length, members: g.builtIn ? [] : g.members.map((m) => m.name),
      offToday: [...new Set(mine.filter((o) => o.day === today).map((o) => `${o.name}${o.half_day ? ' (half day)' : ''}`))],
      offThisWeek: [...week.entries()].map(([name, days]) => ({ name, days })),
    }
  })
}

/** Groups to filter by (Weekly Reports, Leaves): id + name, "All members" first. */
export async function groupOptions(tx: Tx, actor: Actor): Promise<{ id: string; name: string }[]> {
  if (!actor.branchId) return []
  const rows = await tx.select({ id: hrGroups.id, name: hrGroups.name }).from(hrGroups).where(eq(hrGroups.branchId, actor.branchId)).orderBy(hrGroups.name)
  return [{ id: ALL_MEMBERS, name: 'All members' }, ...rows]
}
