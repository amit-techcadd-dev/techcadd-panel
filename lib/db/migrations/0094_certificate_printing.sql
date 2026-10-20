-- Printing: a Printing role whose queue (Print Certificates) lists every certificate issued. Downloading one to print
-- records it here, so the certificate shows as printed (when, by whom, how many times) without anyone ticking it.
-- One row per download: the log only grows (no update, no delete).
CREATE TABLE IF NOT EXISTS certificate_prints (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	certificate_id uuid NOT NULL REFERENCES certificates(id),
	branch_id uuid NOT NULL REFERENCES branches(id),
	kind text DEFAULT 'course' NOT NULL CHECK (kind IN ('course', 'project')),
	printed_by uuid REFERENCES users(id),
	printed_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS certificate_prints_certificate_idx ON certificate_prints (certificate_id, kind, printed_at);--> statement-breakpoint
ALTER TABLE certificate_prints ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE certificate_prints FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- staff of the certificate's branch (head office: every branch); writing one needs the printing:update permission
CREATE POLICY certificate_prints_read ON certificate_prints FOR SELECT USING (app_role() <> 'student' AND (app_is_super() OR branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY certificate_prints_add ON certificate_prints FOR INSERT WITH CHECK (app_role() <> 'student' AND (app_is_super() OR branch_id = app_branch()) AND app_has_perm('printing:update') AND printed_by = app_user());--> statement-breakpoint
GRANT SELECT, INSERT ON certificate_prints TO techcadd_app;--> statement-breakpoint

-- the Printing role (matches DEFAULT_ROLES in lib/auth/permissions.ts); the branch manager runs printing too
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system) VALUES
  ('printing', 'Printing', 'Prints the certificates: each one issued shows up in their queue; downloading it marks it printed.', 'staff', false,
   ARRAY['printing:read', 'printing:update']::text[], true)
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['printing:read', 'printing:update']) AS x ORDER BY x)
WHERE key = 'branch_manager';
