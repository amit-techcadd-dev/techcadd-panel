-- B2B partners: their own referral links (and QR codes) and a fee sheet for each partner.
--  * ref_code: a partner's permanent code in their public links: /refer/<code> (a lead form) and /refer/<code>/register
--    (the full registration form). What people send there arrives in the B2B inbox under that partner, like any of their leads.
--  * b2b_leads.kind: 'lead' (name, phone, course…) or 'registration' (the student filled in the whole registration form;
--    details holds it). via: where it came from (portal, upload, link).
--  * b2b_fee_sheets: the fee structure the institute gives a partner (fees differ by location): a PDF or a Word file,
--    one per partner. A Word file's text and tables are read once (blocks) so the portal shows them as tables.
ALTER TABLE b2b_partners ADD COLUMN IF NOT EXISTS ref_code text;--> statement-breakpoint
UPDATE b2b_partners SET ref_code = lower(substr(md5(random()::text || id::text), 1, 10)) WHERE ref_code IS NULL;--> statement-breakpoint
ALTER TABLE b2b_partners ALTER COLUMN ref_code SET NOT NULL;--> statement-breakpoint
ALTER TABLE b2b_partners ALTER COLUMN ref_code SET DEFAULT lower(substr(md5(random()::text || clock_timestamp()::text), 1, 10));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS b2b_partners_ref_code_uq ON b2b_partners (ref_code);--> statement-breakpoint
ALTER TABLE b2b_leads ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'lead';--> statement-breakpoint
ALTER TABLE b2b_leads ADD COLUMN IF NOT EXISTS details jsonb;--> statement-breakpoint
ALTER TABLE b2b_leads ADD COLUMN IF NOT EXISTS via text NOT NULL DEFAULT 'portal';--> statement-breakpoint
ALTER TABLE b2b_leads DROP CONSTRAINT IF EXISTS b2b_leads_kind_ck;--> statement-breakpoint
ALTER TABLE b2b_leads ADD CONSTRAINT b2b_leads_kind_ck CHECK (kind IN ('lead', 'registration'));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS b2b_fee_sheets (
  partner_id uuid PRIMARY KEY REFERENCES b2b_partners(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  data bytea NOT NULL,
  blocks jsonb,
  uploaded_by uuid REFERENCES users(id),
  uploaded_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
ALTER TABLE b2b_fee_sheets ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE b2b_fee_sheets FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY b2b_fee_sheets_staff ON b2b_fee_sheets FOR ALL USING (app_is_super() OR app_has_perm('b2b:read')) WITH CHECK (app_is_super() OR app_has_perm('b2b:update'));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON b2b_fee_sheets TO techcadd_app;
