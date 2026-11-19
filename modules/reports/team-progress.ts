// Team progress: each counselor's and telecaller's leads in a period and what became of them, ranked.
//   Leads     random calls and leads that were theirs: taken by them, given to them, or moved from them to the RM team
//   Registered how many of those registered (a call counts once it became a lead that registered). A registration
//              someone asked for ("Request registration") counts only for the one who asked, not the counselor
//   Requested  registrations they asked a counselor for in the period (and how many of them are registered)
//   In 3 days registered within 3 days of coming (what a counselor closes before the RM team would take it)
//   To RM     moved from them to the RM team (by itself or sent)
//   Dead      marked dead
//   Follow-ups calls / updates they recorded in the period
// Ranked by registrations, then conversion. Read with an explicit branch filter (the branch, or head office's working
// branch / every branch), so everyone allowed sees the whole team's board.
import { sql } from 'drizzle-orm'
import { assertCan, can } from '@/lib/auth/permissions'
import { withSystem, type Actor } from '@/lib/db/withTenant'

export type TeamRow = {
  userId: string; name: string; roles: string; branch: string | null; rank: number
  leads: number; calls: number; registered: number; inThreeDays: number; toRm: number; dead: number; followUps: number; conversion: number
  requested: number; requestedDone: number
}
export type TeamQuery = { from: string; to: string; role?: 'all' | 'counselor' | 'telecaller' | 'rm_team'; userId?: string | null }

export const canSeeTeamProgress = (actor: Actor) => can(actor, 'read', 'report') || can(actor, 'assign', 'lead')

export async function teamProgress(actor: Actor, q: TeamQuery): Promise<TeamRow[]> {
  if (!canSeeTeamProgress(actor)) assertCan(actor, 'read', 'report')
  const b = actor.branchId ?? null
  const inB = (col: ReturnType<typeof sql>) => sql`(${b}::uuid is null or ${col} = ${b}::uuid)`
  const inP = (col: ReturnType<typeof sql>) => sql`(${col} at time zone 'Asia/Kolkata')::date between ${q.from}::date and ${q.to}::date`
  const role = q.role && q.role !== 'all' ? q.role : null
  return withSystem(async (tx) => {
    const rows = (await tx.execute<{ id: string; name: string; roles: string; branch: string | null; leads: number; calls: number; registered: number; in3: number; to_rm: number; dead: number; ups: number; rq: number; rq_done: number }>(sql`
      with el as (
        -- a registration with credit_to (it was requested) counts only for that person
        select e.id, e.created_at, e.status, e.rm_from, u.uid,
          ((e.status = 'joined' or exists (select 1 from registrations r where r.enquiry_id = e.id and r.deleted_at is null))
            and not exists (select 1 from registrations r where r.enquiry_id = e.id and r.deleted_at is null and r.credit_to is not null and r.credit_to <> u.uid)) as reg,
          (select min(r.created_at) from registrations r where r.enquiry_id = e.id and r.deleted_at is null and (r.credit_to is null or r.credit_to = u.uid)) as reg_at
        from enquiries e cross join lateral (select distinct x as uid from unnest(array[e.assigned_to, e.created_by, e.rm_from, e.reg_request_by]) x where x is not null) u
        where e.deleted_at is null and ${inB(sql`e.branch_id`)} and ${inP(sql`e.created_at`)}
      ), cl as (
        select k.id, k.status, k.rm_from, u.uid,
          (k.enquiry_id is not null and exists (select 1 from registrations r where r.enquiry_id = k.enquiry_id and r.deleted_at is null and (r.credit_to is null or r.credit_to = u.uid))) as reg
        from calls k cross join lateral (select distinct x as uid from unnest(array[k.assigned_to, k.received_by, k.rm_from]) x where x is not null) u
        where k.deleted_at is null and ${inB(sql`k.branch_id`)} and ${inP(sql`k.called_at`)}
      ), rq as (
        select e.reg_request_by as uid, count(*)::int as n,
          count(*) filter (where exists (select 1 from registrations r where r.enquiry_id = e.id and r.deleted_at is null))::int as done
        from enquiries e where e.deleted_at is null and e.reg_request_by is not null and ${inB(sql`e.branch_id`)} and ${inP(sql`e.reg_request_at`)}
        group by 1
      ), ups as (
        select by_user as uid, count(*)::int as n from (
          select ev.by_user from enquiry_events ev where ev.from_status is not null and ${inB(sql`ev.branch_id`)} and ${inP(sql`ev.at`)}
          union all select f.by_user from call_followups f where ${inB(sql`f.branch_id`)} and ${inP(sql`f.called_at`)}) z
        where by_user is not null group by 1
      ), who as (select uid from el union select uid from cl union select uid from ups union select uid from rq)
      select u.id, u.name, br.name as branch,
        coalesce((select string_agg(distinct ro.name, ', ') from user_roles ur join roles ro on ro.key = ur.role where ur.user_id = u.id), '') as roles,
        (select count(*)::int from el where el.uid = u.id) as leads,
        (select count(*)::int from cl where cl.uid = u.id) as calls,
        (select count(*)::int from el where el.uid = u.id and el.reg) + (select count(*)::int from cl where cl.uid = u.id and cl.reg) as registered,
        (select count(*)::int from el where el.uid = u.id and el.reg_at is not null and el.reg_at < el.created_at + interval '3 days') as in3,
        (select count(*)::int from el where el.rm_from = u.id and el.uid = u.id) + (select count(*)::int from cl where cl.rm_from = u.id and cl.uid = u.id) as to_rm,
        (select count(*)::int from el where el.uid = u.id and el.status = 'dead') + (select count(*)::int from cl where cl.uid = u.id and cl.status = 'Dead lead') as dead,
        coalesce((select n from ups where ups.uid = u.id), 0) as ups,
        coalesce((select n from rq where rq.uid = u.id), 0) as rq, coalesce((select done from rq where rq.uid = u.id), 0) as rq_done
      from who join users u on u.id = who.uid left join branches br on br.id = u.branch_id
      where u.deleted_at is null
        and (${role}::text is null or exists (select 1 from user_roles ur where ur.user_id = u.id and ur.role = ${role}))
        and (${q.userId ?? null}::uuid is null or u.id = ${q.userId ?? null}::uuid)
        ${actor.ownOnly ? sql`and u.id = ${actor.userId}::uuid` : sql``}`)).rows
    return rows
      .map((r) => {
        const total = r.leads + r.calls
        return { userId: r.id, name: r.name, roles: r.roles, branch: r.branch, rank: 0, leads: r.leads, calls: r.calls, registered: r.registered, inThreeDays: r.in3, toRm: r.to_rm, dead: r.dead, followUps: r.ups, requested: r.rq, requestedDone: r.rq_done, conversion: total ? Math.round((r.registered / total) * 1000) / 10 : 0 }
      })
      .sort((x, y) => y.registered - x.registered || y.conversion - x.conversion || y.inThreeDays - x.inThreeDays || y.followUps - x.followUps)
      .map((r, i) => ({ ...r, rank: i + 1 }))
  })
}
