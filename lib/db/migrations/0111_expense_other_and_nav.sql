-- 1) Expenses: an expense in the "Other" category says what it was (other_label), shown as "Other: <label>".
-- 2) Each person's own sidebar: their groups (renamed, added), the order of the pages and the pages they hide. Only the
--    person reads or changes their own; what they may open still comes from their permissions.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS other_label text;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS user_nav_layouts (
	user_id uuid PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	layout jsonb NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE user_nav_layouts ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE user_nav_layouts FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY user_nav_layouts_own ON user_nav_layouts FOR ALL USING (user_id = app_user()) WITH CHECK (user_id = app_user());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON user_nav_layouts TO techcadd_app;
