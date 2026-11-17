-- HR: employees (every one a panel login, with an HR profile: code, RFID card, shift, joining date), staff attendance
-- from the ESP32 card readers and the /attendance kiosk (picture + location), leaves with a paid-leave allowance, the
-- task chart (who may give tasks to whom), tasks and weekly reports. Moved over from the old Firebase attendance
-- system, which is retired (start fresh: no data is copied).
-- Everyone with an HR profile sees and does their own (My HR, Tasks) without any tick; the rest has its own ticks
-- (areas staff, task, weeklyreport, kiosk). Times of day are India time text: "HH:MM" shifts, "HH:MM:SS" check-in / out.

CREATE TABLE IF NOT EXISTS hr_settings (
	branch_id uuid PRIMARY KEY REFERENCES branches(id) ON DELETE CASCADE,
	weekly_off smallint[] DEFAULT '{0}' NOT NULL CHECK (weekly_off <@ '{0,1,2,3,4,5,6}'::smallint[]),
	paid_leaves_year numeric(5,1) DEFAULT 12 NOT NULL CHECK (paid_leaves_year >= 0 AND paid_leaves_year <= 365),
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_holidays (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
	day date NOT NULL,
	name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_holidays_uq ON hr_holidays (coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), day);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_employees (
	user_id uuid PRIMARY KEY REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	emp_code text NOT NULL CHECK (emp_code ~ '^[A-Za-z0-9][A-Za-z0-9_/-]{0,29}$'),
	card_uid text CHECK (card_uid ~ '^[A-F0-9]{4,32}$'),
	designation text,
	department text,
	joining_date date,
	shift_start text DEFAULT '09:00' NOT NULL CHECK (shift_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	shift_end text DEFAULT '18:00' NOT NULL CHECK (shift_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	paid_leaves_year numeric(5,1) CHECK (paid_leaves_year IS NULL OR (paid_leaves_year >= 0 AND paid_leaves_year <= 365)),
	is_active boolean DEFAULT true NOT NULL,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	CHECK (shift_start <> shift_end)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_employees_code_uq ON hr_employees (lower(emp_code));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_employees_card_uq ON hr_employees (card_uid) WHERE card_uid IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_employees_branch_idx ON hr_employees (branch_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_shift_days (
	user_id uuid NOT NULL REFERENCES hr_employees(user_id) ON DELETE CASCADE,
	branch_id uuid NOT NULL REFERENCES branches(id),
	day date NOT NULL,
	shift_start text NOT NULL CHECK (shift_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	shift_end text NOT NULL CHECK (shift_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	PRIMARY KEY (user_id, day),
	CHECK (shift_start <> shift_end)
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_attendance_photos (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/webp', 'image/png')),
	data bytea NOT NULL CHECK (octet_length(data) <= 1048576),
	taken_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_attendance_photos_user_idx ON hr_attendance_photos (user_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_attendance (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	day date NOT NULL,
	check_in text CHECK (check_in ~ '^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$'),
	check_out text CHECK (check_out ~ '^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$'),
	in_source text CHECK (in_source IN ('reader', 'kiosk', 'manual', 'edit')),
	out_source text CHECK (out_source IN ('reader', 'kiosk', 'manual', 'edit')),
	in_reader_id uuid,
	out_reader_id uuid,
	in_lat double precision, in_lng double precision, out_lat double precision, out_lng double precision,
	in_photo_id uuid REFERENCES hr_attendance_photos(id),
	out_photo_id uuid REFERENCES hr_attendance_photos(id),
	marked_present boolean DEFAULT false NOT NULL,
	present_reason text,
	present_by uuid REFERENCES users(id),
	edited_by uuid REFERENCES users(id),
	edited_at timestamp with time zone,
	edit_reason text,
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	-- a check-out never without a check-in; marked present always says why
	CHECK (check_out IS NULL OR check_in IS NOT NULL),
	CHECK (NOT marked_present OR length(trim(coalesce(present_reason, ''))) >= 3)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_attendance_user_day_uq ON hr_attendance (user_id, day);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_attendance_branch_day_idx ON hr_attendance (branch_id, day);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_readers (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
	branch_id uuid REFERENCES branches(id),
	token_hash text NOT NULL,
	status text DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'approved', 'revoked')),
	requested_at timestamp with time zone DEFAULT now() NOT NULL,
	approved_by uuid REFERENCES users(id),
	approved_at timestamp with time zone,
	last_seen_at timestamp with time zone,
	last_ip text,
	CHECK (status <> 'approved' OR branch_id IS NOT NULL)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_readers_token_uq ON hr_readers (token_hash);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_unknown_cards (
	card_uid text PRIMARY KEY CHECK (card_uid ~ '^[A-F0-9]{4,32}$'),
	branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
	reader_id uuid REFERENCES hr_readers(id) ON DELETE SET NULL,
	reader_name text,
	last_seen_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_leaves (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	from_day date NOT NULL,
	to_day date NOT NULL,
	half_day boolean DEFAULT false NOT NULL,
	kind text DEFAULT 'paid' NOT NULL CHECK (kind IN ('paid', 'unpaid')),
	days numeric(5,1) NOT NULL CHECK (days > 0),
	reason text NOT NULL CHECK (length(trim(reason)) >= 3),
	status text DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
	applied_by uuid REFERENCES users(id),
	applied_at timestamp with time zone DEFAULT now() NOT NULL,
	decided_by uuid REFERENCES users(id),
	decided_at timestamp with time zone,
	decision_note text,
	CHECK (to_day >= from_day),
	CHECK (NOT half_day OR from_day = to_day)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_leaves_user_idx ON hr_leaves (user_id, from_day);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_leaves_branch_idx ON hr_leaves (branch_id, status);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS task_givers (
	giver_id uuid NOT NULL REFERENCES users(id),
	receiver_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY (giver_id, receiver_id),
	CHECK (giver_id <> receiver_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS task_givers_branch_idx ON task_givers (branch_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS tasks (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid NOT NULL REFERENCES branches(id),
	title text NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 200),
	details text,
	assigned_by uuid NOT NULL REFERENCES users(id),
	assigned_to uuid NOT NULL REFERENCES users(id),
	due_on date,
	priority text DEFAULT 'normal' NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
	status text DEFAULT 'open' NOT NULL CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	done_at timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tasks_to_idx ON tasks (assigned_to, status);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tasks_by_idx ON tasks (assigned_by);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tasks_branch_idx ON tasks (branch_id, status);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS task_comments (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
	user_id uuid NOT NULL REFERENCES users(id),
	body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 4000),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS task_comments_task_idx ON task_comments (task_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS weekly_reports (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	week_start date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
	done text NOT NULL CHECK (length(trim(done)) BETWEEN 3 AND 8000),
	next_plan text,
	blockers text,
	submitted_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	reviewed_by uuid REFERENCES users(id),
	reviewed_at timestamp with time zone,
	review_note text
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS weekly_reports_user_week_uq ON weekly_reports (user_id, week_start);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS weekly_reports_branch_week_idx ON weekly_reports (branch_id, week_start);--> statement-breakpoint

-- ---- Row-level security ------------------------------------------------------------------------------------------
-- Pattern: head office everything; a branch its own rows; a person always their own; each change its own tick. The
-- card readers write through the system (withSystem), never as a user. Students never see any of it.

ALTER TABLE hr_settings ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_settings FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_settings_read ON hr_settings FOR SELECT USING (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_settings_write ON hr_settings FOR INSERT WITH CHECK ((app_is_super() OR branch_id = app_branch()) AND (app_has_perm('staff:plan') OR app_has_perm('staff:leave')));--> statement-breakpoint
CREATE POLICY hr_settings_update ON hr_settings FOR UPDATE USING ((app_is_super() OR branch_id = app_branch()) AND (app_has_perm('staff:plan') OR app_has_perm('staff:leave')));--> statement-breakpoint
CREATE POLICY student_deny ON hr_settings AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_settings TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_holidays ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_holidays FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_holidays_read ON hr_holidays FOR SELECT USING (branch_id IS NULL OR app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_holidays_write ON hr_holidays FOR ALL
  USING (app_has_perm('staff:plan') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:plan') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_holidays AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_holidays TO techcadd_app;--> statement-breakpoint

-- profiles: everyone in the branch sees them (names, codes and shifts for tasks, reports and the kiosk); changes need ticks
ALTER TABLE hr_employees ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_employees FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_employees_read ON hr_employees FOR SELECT USING (app_is_super() OR branch_id = app_branch() OR user_id = app_user());--> statement-breakpoint
CREATE POLICY hr_employees_insert ON hr_employees FOR INSERT WITH CHECK (app_has_perm('staff:create') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY hr_employees_update ON hr_employees FOR UPDATE
  USING ((app_has_perm('staff:update') OR app_has_perm('staff:leave')) AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_deny ON hr_employees AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_employees TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_shift_days ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_shift_days FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_shift_days_read ON hr_shift_days FOR SELECT USING (app_is_super() OR branch_id = app_branch() OR user_id = app_user());--> statement-breakpoint
CREATE POLICY hr_shift_days_write ON hr_shift_days FOR ALL
  USING (app_has_perm('staff:update') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:update') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_shift_days AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_shift_days TO techcadd_app;--> statement-breakpoint

-- attendance: one's own; the branch's with "See"; written by the kiosk, by staff with a change tick, or the system
ALTER TABLE hr_attendance ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_attendance FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_attendance_read ON hr_attendance FOR SELECT
  USING (user_id = app_user() OR app_is_super() OR (branch_id = app_branch() AND (app_has_perm('staff:read') OR app_has_perm('kiosk:create'))));--> statement-breakpoint
CREATE POLICY hr_attendance_insert ON hr_attendance FOR INSERT
  WITH CHECK ((app_is_super() OR branch_id = app_branch()) AND (app_has_perm('kiosk:create') OR app_has_perm('staff:times') OR app_has_perm('staff:present') OR app_has_perm('staff:update')));--> statement-breakpoint
CREATE POLICY hr_attendance_update ON hr_attendance FOR UPDATE
  USING ((app_is_super() OR branch_id = app_branch()) AND (app_has_perm('kiosk:create') OR app_has_perm('staff:times') OR app_has_perm('staff:present') OR app_has_perm('staff:update')))
  WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_deny ON hr_attendance AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_attendance TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_attendance_photos ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_attendance_photos FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_attendance_photos_read ON hr_attendance_photos FOR SELECT
  USING (user_id = app_user() OR app_is_super() OR (branch_id = app_branch() AND app_has_perm('staff:read')));--> statement-breakpoint
CREATE POLICY hr_attendance_photos_insert ON hr_attendance_photos FOR INSERT
  WITH CHECK (app_has_perm('kiosk:create') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_attendance_photos AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT ON hr_attendance_photos TO techcadd_app;--> statement-breakpoint

-- readers: a pending one (no branch yet) is seen by everyone who approves readers; an approved one by its branch
ALTER TABLE hr_readers ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_readers FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_readers_scope ON hr_readers FOR ALL
  USING (app_has_perm('staff:assign') AND (app_is_super() OR branch_id IS NULL OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:assign') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_readers AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_readers TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_unknown_cards ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_unknown_cards FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_unknown_cards_scope ON hr_unknown_cards FOR ALL
  USING ((app_has_perm('staff:read') OR app_has_perm('staff:update')) AND (app_is_super() OR branch_id IS NULL OR branch_id = app_branch()))
  WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_deny ON hr_unknown_cards AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_unknown_cards TO techcadd_app;--> statement-breakpoint

-- leaves: one's own (apply, cancel while pending); the branch's with "See"; deciding needs "Approve leaves"
ALTER TABLE hr_leaves ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_leaves FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_leaves_read ON hr_leaves FOR SELECT
  USING (user_id = app_user() OR app_is_super() OR (branch_id = app_branch() AND (app_has_perm('staff:read') OR app_has_perm('staff:approve'))));--> statement-breakpoint
CREATE POLICY hr_leaves_insert ON hr_leaves FOR INSERT
  WITH CHECK (applied_by = app_user() AND (user_id = app_user() OR (app_has_perm('staff:approve') AND (app_is_super() OR branch_id = app_branch()))));--> statement-breakpoint
CREATE POLICY hr_leaves_update ON hr_leaves FOR UPDATE
  USING ((user_id = app_user() AND status = 'pending') OR (app_has_perm('staff:approve') AND (app_is_super() OR branch_id = app_branch())))
  WITH CHECK (user_id = app_user() OR (app_has_perm('staff:approve') AND (app_is_super() OR branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY student_deny ON hr_leaves AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_leaves TO techcadd_app;--> statement-breakpoint

-- the task chart: everyone in the branch reads it (to know whom they may give tasks); "Task chart" changes it
ALTER TABLE task_givers ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE task_givers FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY task_givers_read ON task_givers FOR SELECT USING (app_is_super() OR branch_id = app_branch() OR giver_id = app_user());--> statement-breakpoint
CREATE POLICY task_givers_write ON task_givers FOR ALL
  USING (app_has_perm('task:plan') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('task:plan') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON task_givers AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON task_givers TO techcadd_app;--> statement-breakpoint

-- tasks: the giver and the receiver always; the branch's with "See every task". Giving follows the chart (checked in
-- the service and here: the giver is always the one asking).
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tasks_read ON tasks FOR SELECT
  USING (assigned_to = app_user() OR assigned_by = app_user() OR app_is_super() OR (branch_id = app_branch() AND app_has_perm('task:read')));--> statement-breakpoint
CREATE POLICY tasks_insert ON tasks FOR INSERT
  WITH CHECK (assigned_by = app_user() AND (app_is_super() OR branch_id = app_branch() OR EXISTS (SELECT 1 FROM task_givers g WHERE g.giver_id = app_user() AND g.receiver_id = tasks.assigned_to)));--> statement-breakpoint
CREATE POLICY tasks_update ON tasks FOR UPDATE
  USING (assigned_to = app_user() OR assigned_by = app_user() OR app_is_super() OR (branch_id = app_branch() AND app_has_perm('task:assign')));--> statement-breakpoint
CREATE POLICY student_deny ON tasks AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON tasks TO techcadd_app;--> statement-breakpoint

ALTER TABLE task_comments ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE task_comments FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY task_comments_scope ON task_comments FOR SELECT USING (task_id IN (SELECT id FROM tasks));--> statement-breakpoint
CREATE POLICY task_comments_insert ON task_comments FOR INSERT WITH CHECK (user_id = app_user() AND task_id IN (SELECT id FROM tasks));--> statement-breakpoint
CREATE POLICY student_deny ON task_comments AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT ON task_comments TO techcadd_app;--> statement-breakpoint

-- weekly reports: one's own (write and change); the branch's with "See everyone's"; reviewing needs "Review"
ALTER TABLE weekly_reports ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE weekly_reports FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY weekly_reports_read ON weekly_reports FOR SELECT
  USING (user_id = app_user() OR app_is_super() OR (branch_id = app_branch() AND app_has_perm('weeklyreport:read')));--> statement-breakpoint
CREATE POLICY weekly_reports_insert ON weekly_reports FOR INSERT WITH CHECK (user_id = app_user());--> statement-breakpoint
CREATE POLICY weekly_reports_update ON weekly_reports FOR UPDATE
  USING (user_id = app_user() OR (app_has_perm('weeklyreport:approve') AND (app_is_super() OR branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY student_deny ON weekly_reports AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON weekly_reports TO techcadd_app;--> statement-breakpoint

-- the review fields are set only by a reviewer (never on one's own report); a reviewed report no longer changes
CREATE OR REPLACE FUNCTION weekly_reports_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app_db_owner() THEN RETURN NEW; END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.week_start <> OLD.week_start OR NEW.branch_id <> OLD.branch_id THEN
    RAISE EXCEPTION 'A weekly report stays with its person and week';
  END IF;
  IF (NEW.reviewed_by, NEW.reviewed_at, NEW.review_note) IS DISTINCT FROM (OLD.reviewed_by, OLD.reviewed_at, OLD.review_note)
     AND (NOT app_has_perm('weeklyreport:approve') OR OLD.user_id = app_user()) THEN
    RAISE EXCEPTION 'Only a reviewer can review a weekly report, and never their own';
  END IF;
  IF OLD.reviewed_at IS NOT NULL AND (NEW.done, NEW.next_plan, NEW.blockers) IS DISTINCT FROM (OLD.done, OLD.next_plan, OLD.blockers) THEN
    RAISE EXCEPTION 'This report was reviewed and can no longer be changed';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER weekly_reports_guard BEFORE UPDATE ON weekly_reports FOR EACH ROW EXECUTE FUNCTION weekly_reports_guard();--> statement-breakpoint

-- the card readers have no login: their taps are written by the system (lib/db withSystem), only on these three tables
CREATE POLICY hr_readers_system ON hr_readers FOR ALL USING (app_role() = 'system') WITH CHECK (app_role() = 'system');--> statement-breakpoint
CREATE POLICY hr_unknown_cards_system ON hr_unknown_cards FOR ALL USING (app_role() = 'system') WITH CHECK (app_role() = 'system');--> statement-breakpoint
CREATE POLICY hr_attendance_system ON hr_attendance FOR ALL USING (app_role() = 'system') WITH CHECK (app_role() = 'system');--> statement-breakpoint

-- ---- Roles and ticks ---------------------------------------------------------------------------------------------
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('employee', 'Employee', 'An employee with no other panel work: their own attendance, leaves, tasks and weekly report (My HR, Tasks).', 'staff', false, ARRAY['announcement:read', 'catalog:read']::text[], true)
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('attendance_kiosk', 'Attendance Kiosk', 'The login of the shared attendance screen (/attendance) of a branch: employees mark in / out there with their code or card and a picture.', 'staff', false, ARRAY['catalog:read', 'kiosk:create']::text[], true)
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint

-- head office: every new tick. Branch managers: all of HR except changing recorded times and running the kiosk.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY[
  'staff:read', 'staff:create', 'staff:update', 'staff:assign', 'staff:approve', 'staff:present', 'staff:times', 'staff:leave', 'staff:plan', 'staff:export', 'staff:delete',
  'task:read', 'task:assign', 'task:plan', 'weeklyreport:read', 'weeklyreport:approve', 'kiosk:create']) AS x ORDER BY x)
WHERE key = 'super_admin';--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY[
  'staff:read', 'staff:create', 'staff:update', 'staff:assign', 'staff:approve', 'staff:present', 'staff:leave', 'staff:plan', 'staff:export', 'staff:delete',
  'task:read', 'task:assign', 'task:plan', 'weeklyreport:read', 'weeklyreport:approve']) AS x ORDER BY x)
WHERE key = 'branch_manager';--> statement-breakpoint
UPDATE roles SET updated_at = now(), description = 'People: employees and their logins, cards, shifts, staff attendance, leaves, the task chart and weekly reports; and the interns, whose selection letters and completion certificates they issue.',
  permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY[
  'staff:read', 'staff:create', 'staff:update', 'staff:assign', 'staff:approve', 'staff:present', 'staff:leave', 'staff:plan', 'staff:export', 'staff:delete',
  'task:read', 'task:plan', 'weeklyreport:read', 'weeklyreport:approve']) AS x ORDER BY x)
WHERE key = 'hr';
