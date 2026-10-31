-- 1) Monthly budgets: how much a branch (none: head office's own) means to spend each month in an expense category.
--    The Expenses page, "My day" and the bell warn at 80% and when it is passed. Seen with Expenses → See, set with
--    the new tick Expenses → "Set budgets" (expense:budget), a branch its own, head office every one.
-- 2) Compare: the comparison charts each person builds for themselves (their own, like the menu).
CREATE TABLE IF NOT EXISTS expense_budgets (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
	category_id uuid NOT NULL REFERENCES expense_categories(id),
	amount bigint NOT NULL CHECK (amount > 0),
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS expense_budgets_uq ON expense_budgets (coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), category_id);--> statement-breakpoint
ALTER TABLE expense_budgets ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE expense_budgets FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY expense_budgets_scope ON expense_budgets FOR ALL
  USING (app_is_super() OR branch_id = app_branch()) WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_deny ON expense_budgets AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
CREATE POLICY expense_budgets_read_perm ON expense_budgets AS RESTRICTIVE FOR SELECT USING (app_has_perm('expense:read'));--> statement-breakpoint
CREATE POLICY expense_budgets_insert_perm ON expense_budgets AS RESTRICTIVE FOR INSERT WITH CHECK (app_has_perm('expense:budget'));--> statement-breakpoint
CREATE POLICY expense_budgets_update_perm ON expense_budgets AS RESTRICTIVE FOR UPDATE USING (app_has_perm('expense:budget'));--> statement-breakpoint
CREATE POLICY expense_budgets_delete_perm ON expense_budgets AS RESTRICTIVE FOR DELETE USING (app_has_perm('expense:budget'));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON expense_budgets TO techcadd_app;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS user_compare_charts (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	spec jsonb NOT NULL,
	sort_order integer DEFAULT 0 NOT NULL,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS user_compare_charts_user_idx ON user_compare_charts (user_id, sort_order);--> statement-breakpoint
ALTER TABLE user_compare_charts ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE user_compare_charts FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY user_compare_charts_own ON user_compare_charts FOR ALL USING (user_id = app_user()) WITH CHECK (user_id = app_user());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON user_compare_charts TO techcadd_app;--> statement-breakpoint

-- the new tick (matches DEFAULT_ROLES): the branch manager sets the branch's budgets; head office has everything already
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['expense:budget']) AS x ORDER BY x)
WHERE key = 'branch_manager';
