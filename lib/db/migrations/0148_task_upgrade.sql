-- Tasks, round 3: daily tasks, a link and files, a team, and "Need help".
--  - kind: once (a due day) or daily (every working day the person adds the day's update, e.g. "added two pages";
--    no update today = overdue); until_on: the last day of a daily task (none = until it is closed).
--  - link: a web address for the task. details stay text, written with a small editor (**bold**, *italic*, lists).
--  - One task to many: "each their own" makes one task per person (sharing group_id); "a team" makes one task done
--    together: assigned_to is the first of the team, task_members the others (they see it and work it too).
--  - help_at / help_note: the person (or a team member) asked the giver for help; the giver marks it helped.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS kind text DEFAULT 'once' NOT NULL;--> statement-breakpoint
ALTER TABLE tasks ADD CONSTRAINT tasks_kind_check CHECK (kind IN ('once', 'daily'));--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS until_on date;--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS link text;--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS group_id uuid;--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS team boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS help_at timestamp with time zone;--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS help_note text;--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS help_by uuid REFERENCES users(id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tasks_group_idx ON tasks (group_id);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS task_members (
	task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
	user_id uuid NOT NULL REFERENCES users(id),
	PRIMARY KEY (task_id, user_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS task_members_user_idx ON task_members (user_id);--> statement-breakpoint

-- a daily task's update: one per person per day
CREATE TABLE IF NOT EXISTS task_days (
	task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
	user_id uuid NOT NULL REFERENCES users(id),
	day date NOT NULL,
	note text NOT NULL CHECK (length(note) BETWEEN 1 AND 2000),
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY (task_id, user_id, day)
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS task_files (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
	user_id uuid NOT NULL REFERENCES users(id),
	file_name text NOT NULL,
	mime text NOT NULL CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
	size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
	data bytea NOT NULL,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS task_files_task_idx ON task_files (task_id);--> statement-breakpoint

-- the tasks I am a team member of (read as head office, so the rules below do not ask themselves)
CREATE OR REPLACE FUNCTION app_member_tasks() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS
  $$ SELECT task_id FROM task_members WHERE user_id = app_user() $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_member_tasks() TO techcadd_app;--> statement-breakpoint
-- may I see this task? (the same as tasks_read, with the caller's head-office flag passed in)
CREATE OR REPLACE FUNCTION app_task_visible(t uuid, sup boolean) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS
  $$ SELECT EXISTS (SELECT 1 FROM tasks x WHERE x.id = t AND (sup OR x.assigned_to = app_user() OR x.assigned_by = app_user()
       OR (x.branch_id = app_branch() AND app_has_perm('task:read'))
       OR EXISTS (SELECT 1 FROM task_members m WHERE m.task_id = x.id AND m.user_id = app_user()))) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_task_visible(uuid, boolean) TO techcadd_app;--> statement-breakpoint

-- team members see and work the task too
DROP POLICY IF EXISTS tasks_read ON tasks;--> statement-breakpoint
CREATE POLICY tasks_read ON tasks FOR SELECT
  USING (assigned_to = app_user() OR assigned_by = app_user() OR app_is_super() OR (branch_id = app_branch() AND app_has_perm('task:read')) OR id IN (SELECT app_member_tasks()));--> statement-breakpoint
DROP POLICY IF EXISTS tasks_update ON tasks;--> statement-breakpoint
CREATE POLICY tasks_update ON tasks FOR UPDATE
  USING (assigned_to = app_user() OR assigned_by = app_user() OR app_is_super() OR (branch_id = app_branch() AND app_has_perm('task:assign')) OR id IN (SELECT app_member_tasks()));--> statement-breakpoint

ALTER TABLE task_members ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE task_members FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY task_members_read ON task_members FOR SELECT USING (user_id = app_user() OR app_task_visible(task_id, app_is_super()));--> statement-breakpoint
-- only the giver adds the team (when giving the task)
CREATE POLICY task_members_insert ON task_members FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM tasks x WHERE x.id = task_id AND x.assigned_by = app_user()));--> statement-breakpoint
CREATE POLICY student_deny ON task_members AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT ON task_members TO techcadd_app;--> statement-breakpoint

ALTER TABLE task_days ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE task_days FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY task_days_read ON task_days FOR SELECT USING (app_task_visible(task_id, app_is_super()));--> statement-breakpoint
-- one's own day's update, on a task one sees
CREATE POLICY task_days_insert ON task_days FOR INSERT WITH CHECK (user_id = app_user() AND app_task_visible(task_id, app_is_super()));--> statement-breakpoint
CREATE POLICY task_days_update ON task_days FOR UPDATE USING (user_id = app_user()) WITH CHECK (user_id = app_user());--> statement-breakpoint
CREATE POLICY student_deny ON task_days AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON task_days TO techcadd_app;--> statement-breakpoint

ALTER TABLE task_files ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE task_files FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY task_files_read ON task_files FOR SELECT USING (app_task_visible(task_id, app_is_super()));--> statement-breakpoint
CREATE POLICY task_files_insert ON task_files FOR INSERT WITH CHECK (user_id = app_user() AND app_task_visible(task_id, app_is_super()));--> statement-breakpoint
CREATE POLICY student_deny ON task_files AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT ON task_files TO techcadd_app;
