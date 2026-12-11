-- Print Certificates shows only the certificates someone asked to print ("Request printing" on an issued certificate:
-- counsellor, manager, head office). Asking locks it too (what it prints can no longer change). The ones locked before
-- this count as asked for on their lock, so nothing already in the queue drops out of it.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS print_requested_at timestamptz;--> statement-breakpoint
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS print_requested_by uuid REFERENCES users(id);--> statement-breakpoint
UPDATE certificates SET print_requested_at = locked_at, print_requested_by = locked_by WHERE locked_at IS NOT NULL AND print_requested_at IS NULL;--> statement-breakpoint
GRANT UPDATE (print_requested_at, print_requested_by) ON certificates TO techcadd_app;
