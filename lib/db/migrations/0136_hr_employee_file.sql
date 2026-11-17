-- The employee file. Employment facts (probation, confirmation, the day they leave) sit on hr_employees, which the
-- whole branch reads: an exit date in the past takes the person out of attendance from the day after. Personal details
-- (date of birth, gender, blood group, address, emergency contact) and documents are personal data: their own tables,
-- seen only by the person and by those with the new tick "See personal details" (staff:pii). Birthdays and work
-- anniversaries of the branch are shown to everyone through a function that gives names and the day only (no year).
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS probation_end date;--> statement-breakpoint
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS confirmed_on date;--> statement-breakpoint
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS exit_date date;--> statement-breakpoint
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS exit_reason text CHECK (exit_reason IS NULL OR length(exit_reason) <= 500);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_employee_personal (
	user_id uuid PRIMARY KEY REFERENCES hr_employees(user_id) ON DELETE CASCADE,
	branch_id uuid NOT NULL REFERENCES branches(id),
	date_of_birth date,
	gender text CHECK (gender IS NULL OR gender IN ('female', 'male', 'other')),
	blood_group text CHECK (blood_group IS NULL OR blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
	address text CHECK (address IS NULL OR length(address) <= 500),
	emergency_name text CHECK (emergency_name IS NULL OR length(emergency_name) <= 100),
	emergency_phone text CHECK (emergency_phone IS NULL OR emergency_phone ~ '^[0-9+ -]{6,20}$'),
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_employee_files (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES hr_employees(user_id) ON DELETE CASCADE,
	branch_id uuid NOT NULL REFERENCES branches(id),
	label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
	file_name text NOT NULL,
	mime text NOT NULL CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
	size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
	sha256 text NOT NULL,
	data bytea NOT NULL,
	uploaded_by uuid REFERENCES users(id),
	uploaded_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_employee_files_user_idx ON hr_employee_files (user_id);--> statement-breakpoint

ALTER TABLE hr_employee_personal ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_employee_personal FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_employee_personal_read ON hr_employee_personal FOR SELECT
  USING (user_id = app_user() OR (app_has_perm('staff:pii') AND (app_is_super() OR branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY hr_employee_personal_write ON hr_employee_personal FOR ALL
  USING (app_has_perm('staff:pii') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:pii') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_employee_personal AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_employee_personal TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_employee_files ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_employee_files FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_employee_files_read ON hr_employee_files FOR SELECT
  USING (user_id = app_user() OR (app_has_perm('staff:pii') AND (app_is_super() OR branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY hr_employee_files_write ON hr_employee_files FOR ALL
  USING (app_has_perm('staff:pii') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:pii') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_employee_files AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON hr_employee_files TO techcadd_app;--> statement-breakpoint

-- birthdays and work anniversaries of a branch between two days: names and the day only, for everyone of the branch
CREATE OR REPLACE FUNCTION hr_celebrations(b uuid, from_day date, to_day date)
RETURNS TABLE (user_id uuid, name text, kind text, day date) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH days AS (SELECT d::date AS day FROM generate_series(from_day, to_day, interval '1 day') d)
  SELECT e.user_id, u.name, k.kind, days.day
  FROM hr_employees e JOIN users u ON u.id = e.user_id AND u.deleted_at IS NULL AND u.is_active
  LEFT JOIN hr_employee_personal p ON p.user_id = e.user_id
  CROSS JOIN days
  CROSS JOIN LATERAL (VALUES ('birthday', p.date_of_birth), ('anniversary', e.joining_date)) AS k(kind, d)
  WHERE e.branch_id = b AND e.is_active AND (e.exit_date IS NULL OR e.exit_date >= days.day)
    AND app_role() <> 'student' AND (app_is_super() OR app_branch() = b)
    AND k.d IS NOT NULL AND to_char(k.d, 'MM-DD') = to_char(days.day, 'MM-DD')
    AND (k.kind = 'birthday' OR extract(year FROM days.day) > extract(year FROM k.d))
  ORDER BY days.day, u.name
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION hr_celebrations(uuid, date, date) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION hr_celebrations(uuid, date, date) TO techcadd_app;--> statement-breakpoint

UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['staff:pii']) AS x ORDER BY x)
WHERE key IN ('super_admin', 'branch_manager', 'hr');
