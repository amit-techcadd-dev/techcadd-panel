-- 1. Employees under head office. Head office (super admin) may take an employee under itself: their leaves are approved
--    by head office only (HR still sees them), attendance corrections and "mark present" are decided by head office, and
--    their salary, deductions and payslips are head office's alone - a payroll of their own (scope 'head'), never in the
--    branch's payroll, never seen by HR or the branch. Only head office switches it on or off.
-- 2. The leave chain. A branch names the roles whose people say "allow" or "not allow" before HR decides (default:
--    Counselor and Academic Manager). A leave keeps the roles it needs from the day it is applied (a role with nobody
--    else in the branch is left out). HR approves once every one of them has allowed; anyone of them can stop it. The
--    employee sees only HR's decision. Those who recommend are shown the leaves waiting for them through a function
--    (names, dates, kind, reason) - they need no tick on Leaves.

-- ---- 1. under head office ------------------------------------------------------------------------------------------
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS head_office boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION hr_employees_head_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.head_office IS DISTINCT FROM (CASE WHEN TG_OP = 'INSERT' THEN false ELSE OLD.head_office END)
     AND NOT app_is_super() AND app_role() <> 'system' THEN
    RAISE EXCEPTION 'Only head office takes an employee under itself' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS hr_employees_head_guard ON hr_employees;--> statement-breakpoint
CREATE TRIGGER hr_employees_head_guard BEFORE INSERT OR UPDATE ON hr_employees FOR EACH ROW EXECUTE FUNCTION hr_employees_head_guard();--> statement-breakpoint

-- is this employee under head office (readable in policies whatever the caller may see)
CREATE OR REPLACE FUNCTION hr_is_head(u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS
  $$ SELECT coalesce((SELECT head_office FROM hr_employees WHERE user_id = u), false) $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION hr_is_head(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION hr_is_head(uuid) TO techcadd_app;--> statement-breakpoint

-- salaries of head office's employees: head office only (the person still reads their own)
DROP POLICY IF EXISTS hr_salaries_read ON hr_salaries;--> statement-breakpoint
DROP POLICY IF EXISTS hr_salaries_write ON hr_salaries;--> statement-breakpoint
CREATE POLICY hr_salaries_read ON hr_salaries FOR SELECT
  USING (user_id = app_user() OR app_is_super() OR (app_has_perm('payroll:read') AND branch_id = app_branch() AND NOT hr_is_head(user_id)));--> statement-breakpoint
CREATE POLICY hr_salaries_write ON hr_salaries FOR ALL
  USING (app_has_perm('payroll:update') AND (app_is_super() OR (branch_id = app_branch() AND NOT hr_is_head(user_id))))
  WITH CHECK (app_has_perm('payroll:update') AND (app_is_super() OR (branch_id = app_branch() AND NOT hr_is_head(user_id))));--> statement-breakpoint

-- a payroll is the branch's (its staff) or head office's (the employees under it)
ALTER TABLE hr_payroll_runs ADD COLUMN IF NOT EXISTS scope text DEFAULT 'branch' NOT NULL CHECK (scope IN ('branch', 'head'));--> statement-breakpoint
DROP INDEX IF EXISTS hr_payroll_runs_month_uq;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_payroll_runs_month_uq ON hr_payroll_runs (branch_id, month, scope);--> statement-breakpoint
ALTER TABLE hr_payslips ADD COLUMN IF NOT EXISTS head boolean DEFAULT false NOT NULL;--> statement-breakpoint

DROP POLICY IF EXISTS hr_payroll_runs_read ON hr_payroll_runs;--> statement-breakpoint
DROP POLICY IF EXISTS hr_payroll_runs_insert ON hr_payroll_runs;--> statement-breakpoint
DROP POLICY IF EXISTS hr_payroll_runs_update ON hr_payroll_runs;--> statement-breakpoint
DROP POLICY IF EXISTS hr_payroll_runs_delete ON hr_payroll_runs;--> statement-breakpoint
CREATE POLICY hr_payroll_runs_read ON hr_payroll_runs FOR SELECT
  USING (app_has_perm('payroll:read') AND (app_is_super() OR (branch_id = app_branch() AND scope = 'branch')));--> statement-breakpoint
CREATE POLICY hr_payroll_runs_insert ON hr_payroll_runs FOR INSERT
  WITH CHECK (app_has_perm('payroll:create') AND status = 'draft' AND (app_is_super() OR (branch_id = app_branch() AND scope = 'branch')));--> statement-breakpoint
CREATE POLICY hr_payroll_runs_update ON hr_payroll_runs FOR UPDATE
  USING (((app_has_perm('payroll:create') AND status = 'draft') OR app_has_perm('payroll:approve') OR app_has_perm('payroll:cancel'))
    AND (app_is_super() OR (branch_id = app_branch() AND scope = 'branch')))
  WITH CHECK (app_is_super() OR (branch_id = app_branch() AND scope = 'branch'));--> statement-breakpoint
CREATE POLICY hr_payroll_runs_delete ON hr_payroll_runs FOR DELETE
  USING (app_has_perm('payroll:create') AND status = 'draft' AND (app_is_super() OR (branch_id = app_branch() AND scope = 'branch')));--> statement-breakpoint

DROP POLICY IF EXISTS hr_payslips_read ON hr_payslips;--> statement-breakpoint
DROP POLICY IF EXISTS hr_payslips_insert ON hr_payslips;--> statement-breakpoint
DROP POLICY IF EXISTS hr_payslips_update ON hr_payslips;--> statement-breakpoint
DROP POLICY IF EXISTS hr_payslips_delete ON hr_payslips;--> statement-breakpoint
CREATE POLICY hr_payslips_read ON hr_payslips FOR SELECT
  USING ((user_id = app_user() AND released) OR (app_has_perm('payroll:read') AND (app_is_super() OR (branch_id = app_branch() AND NOT head))));--> statement-breakpoint
CREATE POLICY hr_payslips_insert ON hr_payslips FOR INSERT
  WITH CHECK (app_has_perm('payroll:create') AND NOT released AND (app_is_super() OR (branch_id = app_branch() AND NOT head)));--> statement-breakpoint
CREATE POLICY hr_payslips_update ON hr_payslips FOR UPDATE
  USING (((app_has_perm('payroll:create') AND NOT released) OR app_has_perm('payroll:approve') OR app_has_perm('payroll:cancel'))
    AND (app_is_super() OR (branch_id = app_branch() AND NOT head)))
  WITH CHECK (app_is_super() OR (branch_id = app_branch() AND NOT head));--> statement-breakpoint
CREATE POLICY hr_payslips_delete ON hr_payslips FOR DELETE
  USING (app_has_perm('payroll:create') AND NOT released AND (app_is_super() OR (branch_id = app_branch() AND NOT head)));--> statement-breakpoint

-- ---- 2. the leave chain --------------------------------------------------------------------------------------------
ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS leave_recommenders text[] DEFAULT '{counselor,academic_manager}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE hr_leaves ADD COLUMN IF NOT EXISTS recommend_roles text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_leave_recommendations (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	leave_id uuid NOT NULL REFERENCES hr_leaves(id) ON DELETE CASCADE,
	branch_id uuid NOT NULL REFERENCES branches(id),
	leave_user_id uuid NOT NULL REFERENCES users(id),
	role_key text NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id),
	decision text NOT NULL CHECK (decision IN ('allow', 'deny')),
	note text CHECK (note IS NULL OR length(note) <= 500),
	decided_at timestamp with time zone DEFAULT now() NOT NULL,
	CHECK (user_id <> leave_user_id)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_leave_recommendations_uq ON hr_leave_recommendations (leave_id, role_key);--> statement-breakpoint

-- does the caller hold this role (their main role or an added one)
CREATE OR REPLACE FUNCTION app_holds_role(r text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS
  $$ SELECT app_role() = r OR EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = app_user() AND ur.role = r) $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION app_holds_role(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_holds_role(text) TO techcadd_app;--> statement-breakpoint

-- may the caller give this role's word on this leave: it waits, it is of the caller's branch, it needs that role,
-- the caller holds the role and is not the one on leave
CREATE OR REPLACE FUNCTION hr_can_recommend(l uuid, r text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS
  $$ SELECT EXISTS (SELECT 1 FROM hr_leaves x WHERE x.id = l AND x.status = 'pending' AND x.branch_id = app_branch()
       AND x.user_id <> app_user() AND r = ANY (x.recommend_roles) AND app_holds_role(r)) $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION hr_can_recommend(uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION hr_can_recommend(uuid, text) TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_leave_recommendations ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_leave_recommendations FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- never the one on leave: they see only HR's decision
CREATE POLICY hr_leave_recommendations_read ON hr_leave_recommendations FOR SELECT
  USING (leave_user_id <> app_user() AND (user_id = app_user() OR app_is_super()
    OR (branch_id = app_branch() AND (app_has_perm('staff:read') OR app_has_perm('staff:approve')))));--> statement-breakpoint
CREATE POLICY hr_leave_recommendations_insert ON hr_leave_recommendations FOR INSERT
  WITH CHECK (user_id = app_user() AND hr_can_recommend(leave_id, role_key));--> statement-breakpoint
CREATE POLICY hr_leave_recommendations_update ON hr_leave_recommendations FOR UPDATE
  USING (user_id = app_user() AND hr_can_recommend(leave_id, role_key))
  WITH CHECK (user_id = app_user() AND hr_can_recommend(leave_id, role_key));--> statement-breakpoint
CREATE POLICY student_deny ON hr_leave_recommendations AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_leave_recommendations TO techcadd_app;--> statement-breakpoint

-- the leaves waiting for the caller's word (any role of theirs the leave needs), with what they need to decide
CREATE OR REPLACE FUNCTION hr_leaves_to_recommend()
RETURNS TABLE (leave_id uuid, user_id uuid, name text, emp_code text, designation text, from_day date, to_day date, half_day boolean,
  days numeric, type_name text, reason text, applied_at timestamptz, role_key text, my_decision text, my_note text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT l.id, l.user_id, u.name, e.emp_code, e.designation, l.from_day, l.to_day, l.half_day, l.days, t.name, l.reason, l.applied_at, r.role,
    rec.decision, rec.note
  FROM hr_leaves l
  JOIN users u ON u.id = l.user_id
  LEFT JOIN hr_employees e ON e.user_id = l.user_id
  JOIN hr_leave_types t ON t.id = l.leave_type_id
  CROSS JOIN LATERAL unnest(l.recommend_roles) AS r(role)
  LEFT JOIN hr_leave_recommendations rec ON rec.leave_id = l.id AND rec.role_key = r.role
  WHERE l.status = 'pending' AND l.branch_id = app_branch() AND l.user_id <> app_user() AND app_holds_role(r.role)
    AND app_role() <> 'student' AND (rec.user_id IS NULL OR rec.user_id = app_user())
  ORDER BY l.from_day, u.name
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION hr_leaves_to_recommend() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION hr_leaves_to_recommend() TO techcadd_app;
--> statement-breakpoint

-- the roles a new leave of this person needs: the branch's chosen ones that someone else of the branch holds; none
-- for an employee under head office (head office alone decides)
CREATE OR REPLACE FUNCTION hr_recommend_roles(b uuid, applicant uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN hr_is_head(applicant) THEN '{}'::text[] ELSE coalesce(array_agg(r.role ORDER BY r.ord), '{}'::text[]) END
  FROM unnest(coalesce((SELECT s.leave_recommenders FROM hr_settings s WHERE s.branch_id = b), '{counselor,academic_manager}'::text[])) WITH ORDINALITY AS r(role, ord)
  WHERE EXISTS (SELECT 1 FROM user_roles ur JOIN users u ON u.id = ur.user_id
    WHERE ur.role = r.role AND u.branch_id = b AND u.id <> applicant AND u.is_active AND u.deleted_at IS NULL)
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION hr_recommend_roles(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION hr_recommend_roles(uuid, uuid) TO techcadd_app;
