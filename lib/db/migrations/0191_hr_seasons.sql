-- Season timings: Techcadd's office hours change with the season (e.g. summer 9:00 - 6:00 from 1 April, winter
-- 9:30 - 5:30 from 1 November). A season repeats every year between two month-days (it may run over the new year),
-- for one branch or (head office) every branch; a branch's own season wins over an every-branch one. On those days it
-- is the shift of every employee who follows season timings (on by default); a special-day shift still wins.
CREATE TABLE IF NOT EXISTS hr_seasons (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
	name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
	from_md text NOT NULL CHECK (from_md ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
	to_md text NOT NULL CHECK (to_md ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
	shift_start text NOT NULL CHECK (shift_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	shift_end text NOT NULL CHECK (shift_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	break_start text CHECK (break_start IS NULL OR break_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	break_end text CHECK (break_end IS NULL OR break_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	CHECK (shift_start <> shift_end),
	CHECK ((break_start IS NULL) = (break_end IS NULL))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_seasons_branch_idx ON hr_seasons (branch_id);--> statement-breakpoint
ALTER TABLE hr_seasons ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_seasons FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS hr_seasons_read ON hr_seasons;--> statement-breakpoint
CREATE POLICY hr_seasons_read ON hr_seasons FOR SELECT USING (branch_id IS NULL OR app_is_super() OR branch_id = app_branch());--> statement-breakpoint
DROP POLICY IF EXISTS hr_seasons_write ON hr_seasons;--> statement-breakpoint
CREATE POLICY hr_seasons_write ON hr_seasons FOR ALL
  USING (app_has_perm('staff:plan') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:plan') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
DROP POLICY IF EXISTS student_deny ON hr_seasons;--> statement-breakpoint
CREATE POLICY student_deny ON hr_seasons AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_seasons TO techcadd_app;--> statement-breakpoint
-- an employee on their own hours (a part-timer, a night shift) is taken off season timings
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS follow_season boolean NOT NULL DEFAULT true;
