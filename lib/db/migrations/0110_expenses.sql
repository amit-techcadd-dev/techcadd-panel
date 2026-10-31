-- Expenses: money going out of a branch (rent, salaries, electricity…), each in a category, with its amount, the day it
-- was spent, a remark and any proof (bills, receipts) kept with it. Collections minus expenses = the net profit shown on
-- the dashboard, Collections and Graphs. No branch: head office's own expense. Categories are one list for every branch,
-- kept by head office (Expenses → Categories).
CREATE TABLE IF NOT EXISTS expense_categories (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	name text NOT NULL,
	sort_order integer DEFAULT 0 NOT NULL,
	is_active boolean DEFAULT true NOT NULL,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS expense_categories_name_uq ON expense_categories (lower(name));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS expenses (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid REFERENCES branches(id),
	category_id uuid NOT NULL REFERENCES expense_categories(id),
	amount bigint NOT NULL CHECK (amount > 0),
	spent_on date NOT NULL,
	paid_to text,
	mode_id uuid REFERENCES lookups(id),
	remark text NOT NULL,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS expenses_branch_day_idx ON expenses (branch_id, spent_on);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS expenses_day_idx ON expenses (spent_on);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS expense_files (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	expense_id uuid NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
	branch_id uuid REFERENCES branches(id),
	file_name text NOT NULL,
	mime text NOT NULL,
	size_bytes integer NOT NULL,
	sha256 text NOT NULL,
	data bytea NOT NULL,
	uploaded_by uuid REFERENCES users(id),
	uploaded_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS expense_files_expense_idx ON expense_files (expense_id);--> statement-breakpoint

INSERT INTO expense_categories (name, sort_order) VALUES
  ('Rent', 1), ('Salaries', 2), ('Electricity & water', 3), ('Internet & phone', 4), ('Marketing & ads', 5),
  ('Stationery & printing', 6), ('Repairs & maintenance', 7), ('Travel', 8), ('Refreshments', 9), ('Software & subscriptions', 10), ('Other', 99)
ON CONFLICT DO NOTHING;--> statement-breakpoint

-- categories: every staff member reads them; head office keeps the list
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE expense_categories FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY expense_categories_read ON expense_categories FOR SELECT USING (app_role() <> 'student');--> statement-breakpoint
CREATE POLICY expense_categories_insert ON expense_categories FOR INSERT WITH CHECK (app_is_super() AND app_has_perm('expense:categories'));--> statement-breakpoint
CREATE POLICY expense_categories_update ON expense_categories FOR UPDATE USING (app_is_super() AND app_has_perm('expense:categories')) WITH CHECK (app_is_super() AND app_has_perm('expense:categories'));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON expense_categories TO techcadd_app;--> statement-breakpoint

-- expenses and their files: a branch its own (someone there for their own work only: what they entered); head office
-- every one. Each kind of change needs its own tick, as on the screen.
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE expenses FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY expenses_scope ON expenses FOR ALL
  USING (app_is_super() OR (branch_id = app_branch() AND (NOT app_own_only() OR created_by = app_user())))
  WITH CHECK (app_is_super() OR (branch_id = app_branch() AND (NOT app_own_only() OR created_by = app_user())));--> statement-breakpoint
CREATE POLICY student_deny ON expenses AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
CREATE POLICY expenses_read_perm ON expenses AS RESTRICTIVE FOR SELECT USING (app_has_perm('expense:read'));--> statement-breakpoint
CREATE POLICY expenses_insert_perm ON expenses AS RESTRICTIVE FOR INSERT WITH CHECK (app_has_perm('expense:create') AND created_by = app_user());--> statement-breakpoint
CREATE POLICY expenses_update_perm ON expenses AS RESTRICTIVE FOR UPDATE USING (app_has_perm('expense:update'));--> statement-breakpoint
CREATE POLICY expenses_delete_perm ON expenses AS RESTRICTIVE FOR DELETE USING (app_has_perm('expense:delete'));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON expenses TO techcadd_app;--> statement-breakpoint
ALTER TABLE expense_files ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE expense_files FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY expense_files_scope ON expense_files FOR ALL
  USING (expense_id IN (SELECT id FROM expenses)) WITH CHECK (expense_id IN (SELECT id FROM expenses));--> statement-breakpoint
CREATE POLICY student_deny ON expense_files AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON expense_files TO techcadd_app;--> statement-breakpoint

-- the new Expenses area (matches DEFAULT_ROLES in lib/auth/permissions.ts): the branch manager runs it, the accountant
-- enters and checks expenses; head office has everything already (categories are head office's alone)
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['expense:read', 'expense:create', 'expense:update', 'expense:delete', 'expense:export']) AS x ORDER BY x)
WHERE key = 'branch_manager';--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['expense:read', 'expense:create', 'expense:update', 'expense:export']) AS x ORDER BY x)
WHERE key = 'accountant';
