-- A branch can have several websites (e.g. techcaddludhiana.com and techcadd-ludhiana.in): the forms of any of them send
-- their leads to that branch. Each website belongs to one branch only (host is the key). The first one stays in
-- branches.website_url / website_host as the branch's main website (shown where one website is shown).
CREATE TABLE IF NOT EXISTS branch_websites (
	host text PRIMARY KEY,
	branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE cascade,
	url text NOT NULL,
	sort smallint NOT NULL DEFAULT 0,
	created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS branch_websites_branch_idx ON branch_websites (branch_id, sort);--> statement-breakpoint
ALTER TABLE branch_websites ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE branch_websites FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- like the branch's own row: everyone reads (lead matching, Web Leads); only head office changes them (the app checks too)
CREATE POLICY branch_websites_read ON branch_websites FOR SELECT USING (true);--> statement-breakpoint
CREATE POLICY branch_websites_write ON branch_websites FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON branch_websites TO techcadd_app;--> statement-breakpoint
-- the websites set so far
INSERT INTO branch_websites (host, branch_id, url, sort)
SELECT b.website_host, b.id, coalesce(b.website_url, 'https://' || b.website_host), 0 FROM branches b WHERE b.website_host IS NOT NULL
ON CONFLICT (host) DO NOTHING;
