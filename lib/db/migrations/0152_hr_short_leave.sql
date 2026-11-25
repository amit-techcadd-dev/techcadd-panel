-- Short leave: a few hours out of the day, taken at the branch tablet. Each month an employee has some hours of short
-- leave (the branch's short_leave_hours, 2 by default; an employee's own short_leave_hours wins). On the tablet: their
-- ID, face (and blink), then 1 or 2 hours (within what is left this month) - out_at; back: the next face scan that day
-- marks back_at. The hours excuse that many minutes of coming late / leaving early that day (an approved hours leave of
-- the "Short Leave" type, like a special leave of hours); coming back later than the hours shows as overstay.
ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS short_leave_hours numeric(4,1) DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS short_leave_hours numeric(4,1);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS hr_short_leaves (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	day date NOT NULL,
	hours numeric(3,1) NOT NULL CHECK (hours > 0 AND hours <= 8),
	out_at timestamp with time zone NOT NULL,
	back_at timestamp with time zone,
	out_device uuid,
	back_device uuid,
	leave_id uuid REFERENCES hr_leaves(id) ON DELETE SET NULL,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_short_leaves_user_day_idx ON hr_short_leaves (user_id, day);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_short_leaves_branch_day_idx ON hr_short_leaves (branch_id, day);--> statement-breakpoint
ALTER TABLE hr_short_leaves ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_short_leaves FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_short_leaves_read ON hr_short_leaves FOR SELECT
  USING (user_id = app_user() OR app_is_super() OR (branch_id = app_branch() AND (app_has_perm('staff:read') OR app_has_perm('kiosk:create'))));--> statement-breakpoint
CREATE POLICY hr_short_leaves_insert ON hr_short_leaves FOR INSERT WITH CHECK ((app_is_super() OR branch_id = app_branch()) AND (app_has_perm('kiosk:create') OR app_is_super()));--> statement-breakpoint
CREATE POLICY hr_short_leaves_update ON hr_short_leaves FOR UPDATE
  USING ((app_is_super() OR branch_id = app_branch()) AND (app_has_perm('kiosk:create') OR app_is_super())) WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_deny ON hr_short_leaves AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
-- an employee under admin: HR does not see their short leaves either (0146)
CREATE POLICY core_admin_only ON hr_short_leaves AS RESTRICTIVE FOR SELECT USING (app_sees_core() OR user_id = app_user() OR user_id NOT IN (SELECT app_core_users()));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_short_leaves TO techcadd_app;--> statement-breakpoint
INSERT INTO hr_leave_types (branch_id, key, name, paid, days_a_year, carry_forward, carry_max, sort_order) VALUES
  (NULL, 'short', 'Short Leave', true, NULL, false, NULL, 9)
ON CONFLICT DO NOTHING;
