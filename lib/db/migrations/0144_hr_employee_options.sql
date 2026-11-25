-- Employee options (HR → Employees → an employee):
--  * attendance_mode: how they mark attendance - card, face, or both (a card tap / a face check of the other way is refused)
--  * monthly_paid_leaves: paid leaves earned each month (null = off: their Casual Leave is a yearly number). Unused
--    days carry to the next month; the leave year runs April to March, so what is left on 31 March goes back to zero.
--  * is_manager: may give tasks to everyone of their branch (as "Give tasks to anyone" does, for this one person)
--  * hr_employee_leave_days: per leave type, their own days a year (null = the type's) and the days already used this
--    leave year before they were added here (counted from April; only for the leave year it was typed for)
--  * hr_leaves.hours: a special leave of some hours on one day (e.g. 2 hours), given by HR; it excuses that many
--    minutes of a late check-in or an early leaving that day. A special leave of days is a normal leave of the
--    "Special Leave" type (paid, no limit), given and approved by HR at once.
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS attendance_mode text DEFAULT 'both' NOT NULL CHECK (attendance_mode IN ('card', 'face', 'both'));--> statement-breakpoint
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS monthly_paid_leaves numeric(4,1) CHECK (monthly_paid_leaves IS NULL OR (monthly_paid_leaves >= 0 AND monthly_paid_leaves <= 10));--> statement-breakpoint
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS is_manager boolean DEFAULT false NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_employee_leave_days (
	user_id uuid NOT NULL REFERENCES hr_employees(user_id) ON DELETE CASCADE,
	leave_type_id uuid NOT NULL REFERENCES hr_leave_types(id) ON DELETE CASCADE,
	branch_id uuid NOT NULL REFERENCES branches(id),
	days_a_year numeric(5,1) CHECK (days_a_year IS NULL OR (days_a_year >= 0 AND days_a_year <= 365)),
	used_before numeric(5,1) DEFAULT 0 NOT NULL CHECK (used_before >= 0 AND used_before <= 365),
	used_before_year integer,
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY (user_id, leave_type_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_employee_leave_days_branch_idx ON hr_employee_leave_days (branch_id);--> statement-breakpoint
ALTER TABLE hr_employee_leave_days ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_employee_leave_days FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_employee_leave_days_read ON hr_employee_leave_days FOR SELECT
  USING (user_id = app_user() OR app_is_super() OR (branch_id = app_branch() AND (app_has_perm('staff:read') OR app_has_perm('staff:approve') OR app_has_perm('staff:leave'))));--> statement-breakpoint
CREATE POLICY hr_employee_leave_days_write ON hr_employee_leave_days FOR ALL
  USING (app_has_perm('staff:leave') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:leave') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_employee_leave_days AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_employee_leave_days TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_leaves ADD COLUMN IF NOT EXISTS hours numeric(3,1) CHECK (hours IS NULL OR (hours > 0 AND hours <= 12));--> statement-breakpoint
ALTER TABLE hr_leaves DROP CONSTRAINT IF EXISTS hr_leaves_days_check;--> statement-breakpoint
ALTER TABLE hr_leaves ADD CONSTRAINT hr_leaves_days_check CHECK (days > 0 OR (days = 0 AND hours > 0 AND from_day = to_day));--> statement-breakpoint
-- a leave saved as already approved (a special leave) only by someone who approves leaves, never for themselves
CREATE POLICY hr_leaves_insert_decided ON hr_leaves AS RESTRICTIVE FOR INSERT
  WITH CHECK (status = 'pending' OR (status = 'approved' AND user_id <> app_user() AND app_has_perm('staff:approve') AND decided_by = app_user()));--> statement-breakpoint

INSERT INTO hr_leave_types (branch_id, key, name, paid, days_a_year, carry_forward, carry_max, sort_order) VALUES
  (NULL, 'special', 'Special Leave', true, NULL, false, NULL, 8)
ON CONFLICT DO NOTHING;
