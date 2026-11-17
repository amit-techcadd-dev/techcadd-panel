-- Attendance corrections: an employee asks (My HR) to fix a day they forgot to tap or the reader was off: the times
-- they say and why. Someone with "Approve corrections" (staff:correct) approves (the times are written like an edit,
-- source 'edit') or turns it down with a note; nobody decides their own. One open request per person per day.
CREATE TABLE IF NOT EXISTS hr_corrections (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	day date NOT NULL,
	check_in text CHECK (check_in ~ '^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$'),
	check_out text CHECK (check_out ~ '^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$'),
	reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 500),
	status text DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
	requested_at timestamp with time zone DEFAULT now() NOT NULL,
	decided_by uuid REFERENCES users(id),
	decided_at timestamp with time zone,
	decision_note text,
	CHECK (check_in IS NOT NULL OR check_out IS NOT NULL)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_corrections_open_uq ON hr_corrections (user_id, day) WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_corrections_branch_idx ON hr_corrections (branch_id, status);--> statement-breakpoint

ALTER TABLE hr_corrections ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_corrections FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_corrections_read ON hr_corrections FOR SELECT
  USING (user_id = app_user() OR app_is_super() OR (branch_id = app_branch() AND (app_has_perm('staff:read') OR app_has_perm('staff:correct'))));--> statement-breakpoint
-- one asks only for oneself, in the branch of one's own HR profile
CREATE POLICY hr_corrections_insert ON hr_corrections FOR INSERT
  WITH CHECK (user_id = app_user() AND EXISTS (SELECT 1 FROM hr_employees e WHERE e.user_id = app_user() AND e.branch_id = hr_corrections.branch_id));--> statement-breakpoint
CREATE POLICY hr_corrections_update ON hr_corrections FOR UPDATE
  USING ((user_id = app_user() AND status = 'pending') OR (app_has_perm('staff:correct') AND user_id <> app_user() AND (app_is_super() OR branch_id = app_branch())))
  WITH CHECK (user_id = app_user() OR (app_has_perm('staff:correct') AND (app_is_super() OR branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY student_deny ON hr_corrections AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_corrections TO techcadd_app;--> statement-breakpoint

-- approving writes the day's times: whoever approves corrections may write attendance of their branch
CREATE POLICY hr_attendance_correct_insert ON hr_attendance FOR INSERT
  WITH CHECK (app_has_perm('staff:correct') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY hr_attendance_correct_update ON hr_attendance FOR UPDATE
  USING (app_has_perm('staff:correct') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint

-- the new tick: head office, branch managers and HR (who could change attendance already)
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['staff:correct']) AS x ORDER BY x)
WHERE key IN ('super_admin', 'branch_manager', 'hr');
