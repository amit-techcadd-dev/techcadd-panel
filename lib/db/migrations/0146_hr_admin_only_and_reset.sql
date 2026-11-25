-- 1. "Take under admin": a core employee (hr_employees.head_office) is seen by head office only. HR, the branch manager
-- and everyone else of the branch no longer see their HR records (profile, attendance, leaves, corrections, personal
-- file, salary, payslips, face, teams, weekly reports). The employee still sees their own; the branch tablet (kiosk
-- login) still finds them to mark attendance; the server's own work (card readers, scheduler) is head office.
CREATE OR REPLACE FUNCTION app_core_users() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS
  $$ SELECT user_id FROM hr_employees WHERE head_office $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_core_users() TO techcadd_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_sees_core() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT app_is_super() OR app_role() IN ('attendance_kiosk', 'system') $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_sees_core() TO techcadd_app;--> statement-breakpoint
DROP POLICY IF EXISTS core_admin_only ON hr_employees;--> statement-breakpoint
CREATE POLICY core_admin_only ON hr_employees AS RESTRICTIVE FOR SELECT USING (NOT head_office OR app_sees_core() OR user_id = app_user());--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_attendance', 'hr_attendance_photos', 'hr_shift_days', 'hr_leaves', 'hr_corrections', 'hr_employee_personal',
    'hr_employee_files', 'hr_salaries', 'hr_payslips', 'hr_employee_leave_days', 'hr_face_profiles', 'hr_group_members', 'weekly_reports', 'weekly_reviews'] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = 'user_id') THEN
      EXECUTE format('DROP POLICY IF EXISTS core_admin_only ON %I', t);
      EXECUTE format('CREATE POLICY core_admin_only ON %I AS RESTRICTIVE FOR SELECT USING (app_sees_core() OR user_id = app_user() OR user_id NOT IN (SELECT app_core_users()))', t);
    END IF;
  END LOOP;
END $$;--> statement-breakpoint
-- 2. Reset attendance: head office starts a branch's attendance afresh from a day. Records before it are deleted, and
-- days before it are not counted (not absent, not cut from pay).
ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS attendance_from date;
