-- Registration links (modules/registrations/links.ts): a one-time link the office sends to a student, who fills in their
-- own details; the request then waits for the counselor to add the course and fees and register. Only a hash of the
-- link's token is kept, and of the key of the browser that opened it first.
CREATE TABLE IF NOT EXISTS registration_links (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid NOT NULL REFERENCES branches(id),
	token_hash text NOT NULL,
	status text DEFAULT 'open' NOT NULL,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	expires_at timestamp with time zone NOT NULL,
	opened_at timestamp with time zone,
	open_key text,
	submitted_at timestamp with time zone,
	details jsonb,
	registration_id uuid REFERENCES registrations(id),
	CONSTRAINT registration_links_status_ck CHECK (status IN ('open', 'submitted', 'registered', 'cancelled'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS registration_links_token_uq ON registration_links (token_hash);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS registration_links_branch_idx ON registration_links (branch_id, status, created_at);--> statement-breakpoint
ALTER TABLE registration_links ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE registration_links FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY registration_links_scope ON registration_links FOR ALL USING (app_is_super() OR branch_id = app_branch()) WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_deny ON registration_links AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON registration_links TO techcadd_app;--> statement-breakpoint
-- the new ticks (Roles & Permissions → Registration links): whoever admits students makes links and sees the requests
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions
  || CASE WHEN 'registration:create' = ANY(permissions) THEN ARRAY['reglink:read', 'reglink:create'] ELSE ARRAY[]::text[] END
) AS x ORDER BY x)
WHERE kind = 'staff';
