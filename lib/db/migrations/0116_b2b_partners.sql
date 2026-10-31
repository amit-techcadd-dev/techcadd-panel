-- B2B partners: businesses (coaching centres, agents, colleges…) that send leads. Each has its own login (role
-- b2b_partner, kind 'partner': their own portal, never the staff panel). Their leads wait in the B2B inbox with no branch
-- until a B2B manager sends each to a branch, where it becomes a normal lead (source "B2B", enquiries.b2b_partner_id) and
-- is followed up as usual. The partner earns their commission % of every rupee their students pay; the % is fixed on
-- the lead when it arrives (enquiries.b2b_pct). Payouts to the partner are recorded with their proof.
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_kind_ck;--> statement-breakpoint
ALTER TABLE roles ADD CONSTRAINT roles_kind_ck CHECK (kind IN ('super', 'staff', 'student', 'partner'));--> statement-breakpoint
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('b2b_partner', 'B2B Partner', 'A business partner: sends leads and sees their own leads, students, fees and income in the partner portal.', 'partner', true, '{}', true)
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS b2b_partners (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	business_name text NOT NULL,
	contact_person text NOT NULL,
	phone text NOT NULL,
	email text NOT NULL,
	address text,
	city text,
	state text,
	gst_no text,
	notes text,
	commission_pct numeric(5, 2) CHECK (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 100)), -- none: the default (Settings → B2B)
	user_id uuid UNIQUE REFERENCES users(id),
	is_active boolean DEFAULT true NOT NULL,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS b2b_partners_email_uq ON b2b_partners (lower(email));--> statement-breakpoint

CREATE TABLE IF NOT EXISTS b2b_leads (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	partner_id uuid NOT NULL REFERENCES b2b_partners(id),
	name text NOT NULL,
	phone text NOT NULL,
	phone_norm text NOT NULL,
	email text,
	course text,
	qualification text,
	location text,
	remarks text,
	commission_pct numeric(5, 2) NOT NULL, -- fixed when the lead arrives
	branch_id uuid REFERENCES branches(id), -- none: waiting in the B2B inbox
	enquiry_id uuid REFERENCES enquiries(id),
	placed_by uuid REFERENCES users(id),
	placed_at timestamp with time zone,
	rejected_reason text,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS b2b_leads_partner_phone_uq ON b2b_leads (partner_id, phone_norm);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS b2b_leads_waiting_idx ON b2b_leads (created_at) WHERE enquiry_id IS NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS b2b_payouts (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	partner_id uuid NOT NULL REFERENCES b2b_partners(id),
	amount bigint NOT NULL CHECK (amount > 0), -- paise
	for_month text NOT NULL CHECK (for_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
	paid_on date NOT NULL,
	mode text,
	txn_ref text,
	note text,
	proof_name text,
	proof_mime text,
	proof_size integer,
	proof bytea,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS b2b_payouts_partner_idx ON b2b_payouts (partner_id, paid_on);--> statement-breakpoint

ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS b2b_partner_id uuid REFERENCES b2b_partners(id);--> statement-breakpoint
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS b2b_pct numeric(5, 2);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS enquiries_b2b_idx ON enquiries (b2b_partner_id) WHERE b2b_partner_id IS NOT NULL;--> statement-breakpoint
INSERT INTO lookups (kind, value, sort_order) VALUES ('enquiry_source', 'B2B', 90) ON CONFLICT DO NOTHING;--> statement-breakpoint

-- the staff who manage B2B see and change these (every branch's: partners are the institute's, not a branch's);
-- the server's own connection (head office context) too; partners reach their own rows only through the portal's server code
ALTER TABLE b2b_partners ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE b2b_partners FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY b2b_partners_staff ON b2b_partners FOR ALL USING (app_is_super() OR app_has_perm('b2b:read')) WITH CHECK (app_is_super() OR app_has_perm('b2b:create') OR app_has_perm('b2b:update'));--> statement-breakpoint
ALTER TABLE b2b_leads ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE b2b_leads FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY b2b_leads_staff ON b2b_leads FOR ALL USING (app_is_super() OR app_has_perm('b2b:read')) WITH CHECK (app_is_super() OR app_has_perm('b2b:assign'));--> statement-breakpoint
ALTER TABLE b2b_payouts ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE b2b_payouts FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY b2b_payouts_staff ON b2b_payouts FOR ALL USING (app_is_super() OR app_has_perm('b2b:read')) WITH CHECK (app_is_super() OR app_has_perm('b2b:payout'));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON b2b_partners, b2b_leads TO techcadd_app;--> statement-breakpoint
GRANT SELECT, INSERT ON b2b_payouts TO techcadd_app;
