-- Internship letters stay correctable after they are issued, until they are locked: while not locked, a change of the
-- template or of the intern's details (by whoever may edit them) makes the issued letter again, with its issue date.
-- A locked letter does not change any more; to change it, delete it and issue it again.
ALTER TABLE internships ADD COLUMN IF NOT EXISTS offer_locked_at timestamptz;--> statement-breakpoint
ALTER TABLE internships ADD COLUMN IF NOT EXISTS offer_locked_by uuid REFERENCES users(id);--> statement-breakpoint
ALTER TABLE internships ADD COLUMN IF NOT EXISTS completion_locked_at timestamptz;--> statement-breakpoint
ALTER TABLE internships ADD COLUMN IF NOT EXISTS completion_locked_by uuid REFERENCES users(id);
