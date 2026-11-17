-- Leave types: Casual, Sick, Earned (carried forward), Unpaid… each with its own days a year. Every branch's types
-- (branch_id null, head office keeps them) plus a branch's own. A leave is of one type; its `kind` (paid / unpaid)
-- follows the type. Casual Leave's days a year stay the ones set before (the employee's own number, else the branch's
-- "paid leaves a year"), so nothing anyone was promised changes.
CREATE TABLE IF NOT EXISTS hr_leave_types (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
	key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,29}$'),
	name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 60),
	paid boolean DEFAULT true NOT NULL,
	days_a_year numeric(5,1) CHECK (days_a_year IS NULL OR (days_a_year >= 0 AND days_a_year <= 365)), -- null: no limit (unpaid)
	carry_forward boolean DEFAULT false NOT NULL,
	carry_max numeric(5,1) CHECK (carry_max IS NULL OR (carry_max >= 0 AND carry_max <= 365)),
	sort_order integer DEFAULT 0 NOT NULL,
	is_active boolean DEFAULT true NOT NULL,
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL,
	CHECK (paid OR NOT carry_forward)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_leave_types_key_uq ON hr_leave_types (coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), key);--> statement-breakpoint

INSERT INTO hr_leave_types (branch_id, key, name, paid, days_a_year, carry_forward, carry_max, sort_order) VALUES
  (NULL, 'casual', 'Casual Leave', true, 12, false, NULL, 1),
  (NULL, 'sick', 'Sick Leave', true, 6, false, NULL, 2),
  (NULL, 'earned', 'Earned Leave', true, 15, true, 30, 3),
  (NULL, 'unpaid', 'Unpaid Leave', false, NULL, false, NULL, 9)
ON CONFLICT DO NOTHING;--> statement-breakpoint

ALTER TABLE hr_leaves ADD COLUMN IF NOT EXISTS leave_type_id uuid REFERENCES hr_leave_types(id);--> statement-breakpoint
UPDATE hr_leaves SET leave_type_id = (SELECT id FROM hr_leave_types WHERE branch_id IS NULL AND key = CASE WHEN hr_leaves.kind = 'paid' THEN 'casual' ELSE 'unpaid' END)
WHERE leave_type_id IS NULL;--> statement-breakpoint
ALTER TABLE hr_leaves ALTER COLUMN leave_type_id SET NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_leaves_type_idx ON hr_leaves (leave_type_id);--> statement-breakpoint

-- everyone (staff) reads the types they may apply for; "Leave allowance" keeps them (every branch's: head office)
ALTER TABLE hr_leave_types ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_leave_types FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_leave_types_read ON hr_leave_types FOR SELECT USING (branch_id IS NULL OR app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_leave_types_insert ON hr_leave_types FOR INSERT
  WITH CHECK (app_has_perm('staff:leave') AND (app_is_super() OR (branch_id IS NOT NULL AND branch_id = app_branch())));--> statement-breakpoint
CREATE POLICY hr_leave_types_update ON hr_leave_types FOR UPDATE
  USING (app_has_perm('staff:leave') AND (app_is_super() OR (branch_id IS NOT NULL AND branch_id = app_branch())))
  WITH CHECK (app_is_super() OR (branch_id IS NOT NULL AND branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_leave_types AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON hr_leave_types TO techcadd_app;
