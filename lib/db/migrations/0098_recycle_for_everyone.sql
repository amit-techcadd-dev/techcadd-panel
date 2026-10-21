-- The Recycle Bin for everyone. Records that are removed outright (requests, tickets, templates, documents, tests…) are
-- first copied here, whole, with their own child rows (a ticket's messages, a test's marks), so they can be put back for
-- 30 days (modules/ops/archive.ts). Notes and announcements, hidden with deleted_at, now record who deleted them too.
-- Everyone sees what they deleted; head office sees everything and is the only one to delete for good.
CREATE TABLE IF NOT EXISTS recycle_archive (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	kind text NOT NULL,
	entity_id uuid NOT NULL,
	branch_id uuid,
	title text NOT NULL,
	detail text,
	rows jsonb NOT NULL,
	deleted_by uuid REFERENCES users(id),
	deleted_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS recycle_archive_deleted_idx ON recycle_archive (deleted_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS recycle_archive_by_idx ON recycle_archive (deleted_by, deleted_at);--> statement-breakpoint
ALTER TABLE recycle_archive ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE recycle_archive FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY recycle_archive_read ON recycle_archive FOR SELECT
  USING (app_is_super() OR deleted_by = app_user() OR (branch_id = app_branch() AND app_has_perm('recycle:read')));--> statement-breakpoint
CREATE POLICY recycle_archive_add ON recycle_archive FOR INSERT WITH CHECK (deleted_by = app_user());--> statement-breakpoint
CREATE POLICY student_deny ON recycle_archive AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT ON recycle_archive TO techcadd_app;--> statement-breakpoint
ALTER TABLE notes ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id);--> statement-breakpoint
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id);
