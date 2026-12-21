-- A menu per role: admin arranges the sidebar of a role (groups, order, hidden pages) once, for everyone holding it.
-- fixed = they all get exactly that menu and cannot change it ("Customise menu" is closed); not fixed = it is their
-- starting menu, and each person may still arrange their own (user_nav_layouts, 0111). What anyone may open still
-- comes from their permissions: a menu only arranges.
CREATE TABLE IF NOT EXISTS role_nav_layouts (
	role text PRIMARY KEY NOT NULL REFERENCES roles(key) ON DELETE CASCADE ON UPDATE CASCADE,
	layout jsonb NOT NULL,
	fixed boolean NOT NULL DEFAULT true,
	updated_by uuid REFERENCES users(id),
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE role_nav_layouts ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE role_nav_layouts FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS role_nav_layouts_read ON role_nav_layouts;--> statement-breakpoint
CREATE POLICY role_nav_layouts_read ON role_nav_layouts FOR SELECT USING (true);--> statement-breakpoint
DROP POLICY IF EXISTS role_nav_layouts_write ON role_nav_layouts;--> statement-breakpoint
CREATE POLICY role_nav_layouts_write ON role_nav_layouts FOR ALL USING (app_has_perm('role:update')) WITH CHECK (app_has_perm('role:update'));--> statement-breakpoint
DROP POLICY IF EXISTS student_deny ON role_nav_layouts;--> statement-breakpoint
CREATE POLICY student_deny ON role_nav_layouts AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON role_nav_layouts TO techcadd_app;
