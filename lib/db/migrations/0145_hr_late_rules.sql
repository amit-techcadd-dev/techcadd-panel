-- Late deduction rules (Payroll → Late rules): the branch sets its own ranges of minutes late and what each costs.
-- e.g. 1-3 min: no deduction; 4-15 min: 15 minutes' pay; 16-60 min: half a day; over 60: a full day. A rule is for
-- everyone of the branch (user_ids empty) or for the employees picked; for an employee, a rule made for them wins
-- over an everyone rule of the same minutes. Minutes late are counted after the branch's grace minutes. When a
-- branch has rules, they replace "every N late days cost half a day".
-- A cut of some minutes is a part of a day's pay (minutes / the shift's length), so the payslip's days get two decimals.
CREATE TABLE IF NOT EXISTS hr_late_rules (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
	from_mins smallint NOT NULL CHECK (from_mins >= 1 AND from_mins <= 1440),
	to_mins smallint CHECK (to_mins IS NULL OR (to_mins >= from_mins AND to_mins <= 1440)),
	deduct boolean DEFAULT true NOT NULL,
	cut text DEFAULT 'half_day' NOT NULL CHECK (cut IN ('half_day', 'full_day', 'minutes', 'late_minutes')),
	cut_minutes smallint CHECK (cut_minutes IS NULL OR (cut_minutes >= 1 AND cut_minutes <= 1440)),
	user_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	sort_order smallint DEFAULT 0 NOT NULL,
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	CHECK (NOT deduct OR cut <> 'minutes' OR cut_minutes IS NOT NULL)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_late_rules_branch_idx ON hr_late_rules (branch_id);--> statement-breakpoint
ALTER TABLE hr_late_rules ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_late_rules FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- everyone of the branch may read them (an employee sees what being late costs); payroll:update changes them
CREATE POLICY hr_late_rules_read ON hr_late_rules FOR SELECT USING (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_late_rules_write ON hr_late_rules FOR ALL
  USING (app_has_perm('payroll:update') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('payroll:update') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_late_rules AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_late_rules TO techcadd_app;--> statement-breakpoint
ALTER TABLE hr_payslips ALTER COLUMN late_lop_days TYPE numeric(6,2);--> statement-breakpoint
ALTER TABLE hr_payslips ALTER COLUMN lop_days TYPE numeric(6,2);--> statement-breakpoint
ALTER TABLE hr_payslips ALTER COLUMN paid_days TYPE numeric(6,2);
