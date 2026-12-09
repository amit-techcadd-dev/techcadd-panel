-- A registration link for many students: max_uses students may send their details with it, each as a request of their
-- own (a row whose parent_id is the link). 1 = the one-student link as before.
ALTER TABLE registration_links ADD COLUMN IF NOT EXISTS max_uses integer NOT NULL DEFAULT 1;--> statement-breakpoint
ALTER TABLE registration_links ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES registration_links(id);--> statement-breakpoint
ALTER TABLE registration_links ADD CONSTRAINT registration_links_max_uses_ck CHECK (max_uses BETWEEN 1 AND 500);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS registration_links_parent_idx ON registration_links (parent_id) WHERE parent_id IS NOT NULL;
