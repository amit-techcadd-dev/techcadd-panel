-- Leads to the RM team (the people who hand leads to telecallers: "Hand out leads", lead:assign).
-- A random call or lead still with the person who took it goes to the RM team by itself at 12:00 on day 4 after it came
-- (Settings → Rules: the day, the hour, and the later days after a hold). The counselor may hold it twice (to day 7,
-- then day 10); after that it goes. Registered, dead (and not joined) ones never go. A counselor can also send one
-- now, and ask for one back after it went (the RM team says yes or no). Every step is kept in lead_handovers.
-- Only records added from the day this was switched on (settings rm.since) are moved by themselves.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS rm_at timestamptz;--> statement-breakpoint
ALTER TABLE calls ADD COLUMN IF NOT EXISTS rm_from uuid REFERENCES users(id);--> statement-breakpoint
ALTER TABLE calls ADD COLUMN IF NOT EXISTS hold_count smallint NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS rm_at timestamptz;--> statement-breakpoint
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS rm_from uuid REFERENCES users(id);--> statement-breakpoint
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS hold_count smallint NOT NULL DEFAULT 0;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS calls_rm_idx ON calls (branch_id, rm_at) WHERE rm_at IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS enquiries_rm_idx ON enquiries (branch_id, rm_at) WHERE rm_at IS NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS lead_handovers (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	branch_id uuid NOT NULL REFERENCES branches(id),
	call_id uuid REFERENCES calls(id),
	enquiry_id uuid REFERENCES enquiries(id),
	action text NOT NULL CHECK (action IN ('transfer_auto', 'transfer_manual', 'hold', 'return_request', 'returned', 'assigned')),
	from_user uuid REFERENCES users(id),
	to_user uuid REFERENCES users(id),
	by_user uuid REFERENCES users(id),
	note text CHECK (note IS NULL OR length(note) <= 1000),
	-- a request to get the lead back: pending until the RM team says yes or no
	status text CHECK (status IS NULL OR status IN ('pending', 'approved', 'rejected')),
	decided_by uuid REFERENCES users(id),
	decided_at timestamptz,
	decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 1000),
	created_at timestamptz NOT NULL DEFAULT now(),
	CONSTRAINT lead_handovers_one_record CHECK ((call_id IS NULL) <> (enquiry_id IS NULL))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_handovers_call_idx ON lead_handovers (call_id, created_at) WHERE call_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_handovers_enquiry_idx ON lead_handovers (enquiry_id, created_at) WHERE enquiry_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_handovers_pending_idx ON lead_handovers (branch_id) WHERE status = 'pending';--> statement-breakpoint
ALTER TABLE lead_handovers ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE lead_handovers FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY lead_handovers_read ON lead_handovers FOR SELECT USING (app_is_super() OR branch_id = app_branch() OR from_user = app_user() OR to_user = app_user() OR by_user = app_user());--> statement-breakpoint
CREATE POLICY lead_handovers_write ON lead_handovers FOR INSERT WITH CHECK (app_is_super() OR branch_id = app_branch() OR by_user = app_user());--> statement-breakpoint
CREATE POLICY lead_handovers_decide ON lead_handovers FOR UPDATE USING (app_is_super() OR branch_id = app_branch()) WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_deny ON lead_handovers AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON lead_handovers TO techcadd_app;--> statement-breakpoint
-- the day the moving starts: older calls and leads are left where they are
INSERT INTO settings (key, value) SELECT 'rm.since', to_jsonb(to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'))
WHERE NOT EXISTS (SELECT 1 FROM settings WHERE branch_id IS NULL AND key = 'rm.since');
