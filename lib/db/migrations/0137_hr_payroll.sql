-- Payroll and the attendance policy.
-- Attendance policy (hr_settings, "Weekly off & holidays" tick): grace minutes - a check-in at most this late is On
-- time (no late minutes, no time deducted). 0 = as before.
-- Payroll (a new area, its own ticks): each employee's salary (earnings and fixed deductions, paise), the branch's
-- payroll rules (how a day's pay is worked out, late days that make a half day's loss of pay), and a month's payroll:
-- a draft made from the staff attendance (absent, unpaid leave, half / short days, late days), adjusted with a bonus
-- or a deduction (advance, fine), then locked. Locking releases the payslips: each employee sees their own in My HR.
-- Money never leaks: salaries and payslips are read only by the person themself or with "See payroll".
ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS grace_mins smallint DEFAULT 0 NOT NULL CHECK (grace_mins BETWEEN 0 AND 120);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_salaries (
	user_id uuid PRIMARY KEY REFERENCES hr_employees(user_id) ON DELETE CASCADE,
	branch_id uuid NOT NULL REFERENCES branches(id),
	basic integer DEFAULT 0 NOT NULL CHECK (basic >= 0 AND basic <= 1000000000),
	hra integer DEFAULT 0 NOT NULL CHECK (hra >= 0 AND hra <= 1000000000),
	allowances integer DEFAULT 0 NOT NULL CHECK (allowances >= 0 AND allowances <= 1000000000),
	pf integer DEFAULT 0 NOT NULL CHECK (pf >= 0 AND pf <= 1000000000),
	esi integer DEFAULT 0 NOT NULL CHECK (esi >= 0 AND esi <= 1000000000),
	prof_tax integer DEFAULT 0 NOT NULL CHECK (prof_tax >= 0 AND prof_tax <= 1000000000),
	tds integer DEFAULT 0 NOT NULL CHECK (tds >= 0 AND tds <= 1000000000),
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_salaries_branch_idx ON hr_salaries (branch_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_payroll_settings (
	branch_id uuid PRIMARY KEY REFERENCES branches(id) ON DELETE CASCADE,
	pay_days text DEFAULT 'calendar' NOT NULL CHECK (pay_days IN ('calendar', 'fixed30')),
	lates_per_half_day smallint DEFAULT 0 NOT NULL CHECK (lates_per_half_day BETWEEN 0 AND 31),
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_payroll_runs (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid NOT NULL REFERENCES branches(id),
	month text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
	status text DEFAULT 'draft' NOT NULL CHECK (status IN ('draft', 'locked')),
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	locked_by uuid REFERENCES users(id),
	locked_at timestamp with time zone
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_payroll_runs_month_uq ON hr_payroll_runs (branch_id, month);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_payslips (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	run_id uuid NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE CASCADE,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	month text NOT NULL,
	released boolean DEFAULT false NOT NULL, -- true once the month is locked: the employee sees it
	-- who they were that month
	emp_code text NOT NULL,
	name text NOT NULL,
	designation text,
	department text,
	-- the days
	month_days smallint NOT NULL,
	paid_days numeric(5,1) NOT NULL,
	lop_days numeric(5,1) NOT NULL,
	present_days numeric(5,1) DEFAULT 0 NOT NULL,
	absent_days numeric(5,1) DEFAULT 0 NOT NULL,
	unpaid_leave_days numeric(5,1) DEFAULT 0 NOT NULL,
	paid_leave_days numeric(5,1) DEFAULT 0 NOT NULL,
	half_days smallint DEFAULT 0 NOT NULL,
	short_days smallint DEFAULT 0 NOT NULL,
	late_days smallint DEFAULT 0 NOT NULL,
	late_lop_days numeric(5,1) DEFAULT 0 NOT NULL,
	not_employed_days smallint DEFAULT 0 NOT NULL,
	no_checkout_days smallint DEFAULT 0 NOT NULL,
	-- money, paise: the full month's salary, what was earned for the paid days, deductions, the result
	basic integer NOT NULL, hra integer NOT NULL, allowances integer NOT NULL, gross integer NOT NULL,
	earned_basic integer NOT NULL, earned_hra integer NOT NULL, earned_allowances integer NOT NULL, earned integer NOT NULL,
	lop_amount integer NOT NULL,
	bonus integer DEFAULT 0 NOT NULL CHECK (bonus >= 0),
	pf integer NOT NULL, esi integer NOT NULL, prof_tax integer NOT NULL, tds integer NOT NULL,
	other_deduction integer DEFAULT 0 NOT NULL CHECK (other_deduction >= 0),
	adjust_note text CHECK (adjust_note IS NULL OR length(adjust_note) <= 300),
	net_pay integer NOT NULL CHECK (net_pay >= 0),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_payslips_run_user_uq ON hr_payslips (run_id, user_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_payslips_user_idx ON hr_payslips (user_id, month);--> statement-breakpoint

ALTER TABLE hr_salaries ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_salaries FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_salaries_read ON hr_salaries FOR SELECT
  USING (user_id = app_user() OR (app_has_perm('payroll:read') AND (app_is_super() OR branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY hr_salaries_write ON hr_salaries FOR ALL
  USING (app_has_perm('payroll:update') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('payroll:update') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_salaries AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_salaries TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_payroll_settings ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_payroll_settings FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_payroll_settings_read ON hr_payroll_settings FOR SELECT USING (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_payroll_settings_write ON hr_payroll_settings FOR ALL
  USING (app_has_perm('payroll:update') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('payroll:update') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_payroll_settings AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_payroll_settings TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_payroll_runs ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_payroll_runs FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_payroll_runs_read ON hr_payroll_runs FOR SELECT
  USING (app_has_perm('payroll:read') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY hr_payroll_runs_insert ON hr_payroll_runs FOR INSERT
  WITH CHECK (app_has_perm('payroll:create') AND status = 'draft' AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY hr_payroll_runs_update ON hr_payroll_runs FOR UPDATE
  USING (((app_has_perm('payroll:create') AND status = 'draft') OR app_has_perm('payroll:approve') OR app_has_perm('payroll:cancel')) AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_payroll_runs_delete ON hr_payroll_runs FOR DELETE
  USING (app_has_perm('payroll:create') AND status = 'draft' AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_payroll_runs AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_payroll_runs TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_payslips ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_payslips FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_payslips_read ON hr_payslips FOR SELECT
  USING ((user_id = app_user() AND released) OR (app_has_perm('payroll:read') AND (app_is_super() OR branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY hr_payslips_insert ON hr_payslips FOR INSERT
  WITH CHECK (app_has_perm('payroll:create') AND NOT released AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
-- a released payslip changes only by locking / unlocking the month (Lock payroll, Unlock payroll)
CREATE POLICY hr_payslips_update ON hr_payslips FOR UPDATE
  USING (((app_has_perm('payroll:create') AND NOT released) OR app_has_perm('payroll:approve') OR app_has_perm('payroll:cancel')) AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_payslips_delete ON hr_payslips FOR DELETE
  USING (app_has_perm('payroll:create') AND NOT released AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_payslips AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_payslips TO techcadd_app;--> statement-breakpoint

-- the new ticks: HR prepares (salaries, the draft), accounts and the branch manager lock, head office may unlock
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['payroll:read', 'payroll:update', 'payroll:create', 'payroll:approve', 'payroll:export', 'payroll:cancel']) AS x ORDER BY x)
WHERE key = 'super_admin';--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['payroll:read', 'payroll:update', 'payroll:create', 'payroll:approve', 'payroll:export']) AS x ORDER BY x)
WHERE key = 'branch_manager';--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['payroll:read', 'payroll:update', 'payroll:create', 'payroll:export']) AS x ORDER BY x)
WHERE key = 'hr';--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['payroll:read', 'payroll:approve', 'payroll:export']) AS x ORDER BY x)
WHERE key = 'accountant';
