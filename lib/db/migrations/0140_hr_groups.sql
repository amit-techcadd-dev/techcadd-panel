-- Team groups: HR makes groups of people of a branch (a team, a department, a shift) with a lead; "All members" (every
-- employee of the branch) is built in and never stored. Everyone of the branch sees the groups and who is in them, and in
-- My HR who of their own teams is off (names and days only - never the kind of leave or the reason). Weekly Reports and
-- Leaves filter by group. Keeping groups is a tick of its own: "Team groups" (staff:members).
CREATE TABLE IF NOT EXISTS hr_groups (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
	name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 60),
	description text CHECK (description IS NULL OR length(description) <= 300),
	lead_id uuid REFERENCES users(id),
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_groups_name_uq ON hr_groups (branch_id, lower(name));--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_group_members (
	group_id uuid NOT NULL REFERENCES hr_groups(id) ON DELETE CASCADE,
	user_id uuid NOT NULL REFERENCES users(id),
	branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
	PRIMARY KEY (group_id, user_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_group_members_user_idx ON hr_group_members (user_id);--> statement-breakpoint

ALTER TABLE hr_groups ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_groups FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_groups_read ON hr_groups FOR SELECT USING (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_groups_write ON hr_groups FOR ALL
  USING (app_has_perm('staff:members') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:members') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_groups AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_groups TO techcadd_app;--> statement-breakpoint

ALTER TABLE hr_group_members ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_group_members FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_group_members_read ON hr_group_members FOR SELECT USING (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY hr_group_members_write ON hr_group_members FOR ALL
  USING (app_has_perm('staff:members') AND (app_is_super() OR branch_id = app_branch()))
  WITH CHECK (app_has_perm('staff:members') AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY student_deny ON hr_group_members AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_group_members TO techcadd_app;--> statement-breakpoint

-- who of the caller's branch is off (approved leave) between two days, on working days only: names and days, nothing
-- else; the app shows the caller their own teams' (and the whole branch for "All members")
CREATE OR REPLACE FUNCTION hr_branch_off(from_day date, to_day date)
RETURNS TABLE (user_id uuid, name text, day date, half_day boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT l.user_id, u.name, d::date, l.half_day
  FROM hr_leaves l JOIN users u ON u.id = l.user_id
  CROSS JOIN LATERAL generate_series(greatest(l.from_day, from_day), least(l.to_day, to_day), interval '1 day') AS d
  LEFT JOIN hr_settings s ON s.branch_id = l.branch_id
  WHERE l.status = 'approved' AND l.branch_id = app_branch() AND l.from_day <= to_day AND l.to_day >= from_day
    AND app_role() <> 'student' AND to_day - from_day <= 62
    AND NOT (extract(dow FROM d)::smallint = ANY (coalesce(s.weekly_off, '{0}'::smallint[])))
    AND NOT EXISTS (SELECT 1 FROM hr_holidays h WHERE h.day = d::date AND (h.branch_id IS NULL OR h.branch_id = l.branch_id))
  ORDER BY d, u.name
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION hr_branch_off(date, date) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION hr_branch_off(date, date) TO techcadd_app;--> statement-breakpoint

UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['staff:members']) AS x ORDER BY x)
WHERE key IN ('super_admin', 'branch_manager', 'hr');
