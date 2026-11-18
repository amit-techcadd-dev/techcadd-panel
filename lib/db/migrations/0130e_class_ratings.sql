-- Class ratings: a student rates the day's class (1-5 stars) from the portal home; under 4 stars a remark is needed.
-- One a day per course (changed freely that day). Seen only with the new tick "See class ratings" (classrating:read),
-- given to head office and every branch manager role - not to trainers.
CREATE TABLE IF NOT EXISTS class_ratings (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	branch_id uuid NOT NULL REFERENCES branches(id),
	registration_id uuid NOT NULL REFERENCES registrations(id),
	person_id uuid NOT NULL REFERENCES persons(id),
	day date NOT NULL,
	stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
	remark text CHECK (remark IS NULL OR length(remark) <= 1000),
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	CONSTRAINT class_ratings_low_needs_remark CHECK (stars >= 4 OR length(btrim(coalesce(remark, ''))) >= 3)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS class_ratings_reg_day_uq ON class_ratings (registration_id, day);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS class_ratings_branch_day_idx ON class_ratings (branch_id, day);--> statement-breakpoint
ALTER TABLE class_ratings ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE class_ratings FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY class_ratings_scope ON class_ratings FOR ALL USING (app_is_super() OR branch_id = app_branch()) WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_own ON class_ratings AS RESTRICTIVE FOR ALL USING (app_role() <> 'student' OR person_id = app_person()) WITH CHECK (app_role() <> 'student' OR person_id = app_person());--> statement-breakpoint
CREATE POLICY students_write_only ON class_ratings AS RESTRICTIVE FOR INSERT WITH CHECK (app_role() = 'student');--> statement-breakpoint
CREATE POLICY students_change_only ON class_ratings AS RESTRICTIVE FOR UPDATE USING (app_role() = 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON class_ratings TO techcadd_app;--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['classrating:read']) AS x ORDER BY x)
WHERE key IN ('super_admin', 'branch_manager');
