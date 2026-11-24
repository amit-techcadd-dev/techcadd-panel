-- The weekly summary: the employee's part and the manager's part of one week, side by side with the week's facts
-- (attendance and tasks, worked out by the app from their own tables).
-- 1. The employee's report (weekly_reports) gets a self-rating of the week (1-5) and their highlight / win.
-- 2. The manager's summary (weekly_reviews, new): a rating (1-5), what went well, what to improve, the goals for next
--    week. Written by someone with "Review" (weeklyreport:approve) of the branch, never about themself. It is a draft
--    until shared; once shared the employee sees it (and their own report is closed for changes).
-- 3. The employee acknowledges a shared summary, with a reply if they want. The employee can change nothing else: a
--    trigger keeps every other column as it was when the employee is the one writing.
ALTER TABLE weekly_reports ADD COLUMN IF NOT EXISTS self_rating smallint CHECK (self_rating IS NULL OR self_rating BETWEEN 1 AND 5);--> statement-breakpoint
ALTER TABLE weekly_reports ADD COLUMN IF NOT EXISTS highlight text CHECK (highlight IS NULL OR length(highlight) <= 2000);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS weekly_reviews (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	week_start date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
	reviewer_id uuid NOT NULL REFERENCES users(id),
	rating smallint CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
	went_well text CHECK (went_well IS NULL OR length(went_well) <= 4000),
	to_improve text CHECK (to_improve IS NULL OR length(to_improve) <= 4000),
	goals_next text CHECK (goals_next IS NULL OR length(goals_next) <= 4000),
	status text DEFAULT 'draft' NOT NULL CHECK (status IN ('draft', 'shared')),
	shared_at timestamp with time zone,
	ack_at timestamp with time zone,
	employee_reply text CHECK (employee_reply IS NULL OR length(employee_reply) <= 2000),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	CHECK (user_id <> reviewer_id),
	CHECK (status = 'shared' OR ack_at IS NULL)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS weekly_reviews_user_week_uq ON weekly_reviews (user_id, week_start);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS weekly_reviews_branch_week_idx ON weekly_reviews (branch_id, week_start);--> statement-breakpoint

-- the employee may only acknowledge (and reply): every other column stays as it was
CREATE OR REPLACE FUNCTION weekly_reviews_employee_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id = app_user() THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.branch_id IS DISTINCT FROM OLD.branch_id OR NEW.week_start IS DISTINCT FROM OLD.week_start
      OR NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id OR NEW.rating IS DISTINCT FROM OLD.rating OR NEW.went_well IS DISTINCT FROM OLD.went_well
      OR NEW.to_improve IS DISTINCT FROM OLD.to_improve OR NEW.goals_next IS DISTINCT FROM OLD.goals_next OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.shared_at IS DISTINCT FROM OLD.shared_at OR OLD.status <> 'shared' THEN
      RAISE EXCEPTION 'An employee can only acknowledge their weekly summary' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS weekly_reviews_employee_guard ON weekly_reviews;--> statement-breakpoint
CREATE TRIGGER weekly_reviews_employee_guard BEFORE UPDATE ON weekly_reviews FOR EACH ROW EXECUTE FUNCTION weekly_reviews_employee_guard();--> statement-breakpoint

ALTER TABLE weekly_reviews ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE weekly_reviews FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY weekly_reviews_read ON weekly_reviews FOR SELECT
  USING ((user_id = app_user() AND status = 'shared') OR reviewer_id = app_user() OR app_is_super()
    OR (branch_id = app_branch() AND (app_has_perm('weeklyreport:read') OR app_has_perm('weeklyreport:approve'))));--> statement-breakpoint
CREATE POLICY weekly_reviews_insert ON weekly_reviews FOR INSERT
  WITH CHECK (app_has_perm('weeklyreport:approve') AND reviewer_id = app_user() AND user_id <> app_user() AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY weekly_reviews_update ON weekly_reviews FOR UPDATE
  USING ((user_id = app_user() AND status = 'shared')
    OR (app_has_perm('weeklyreport:approve') AND user_id <> app_user() AND (app_is_super() OR branch_id = app_branch())))
  WITH CHECK (user_id = app_user() OR (user_id <> app_user() AND (app_is_super() OR branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY student_deny ON weekly_reviews AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON weekly_reviews TO techcadd_app;
