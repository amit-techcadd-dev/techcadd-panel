-- Registration requests: a telecaller (or the RM team) whose call brought a student in presses "Request registration"
-- on the lead; a counselor of the branch sees it under Registration requests and registers the student; the admission
-- then counts for the one who asked (Team Progress), not for the counselor. New tick enquiry:reqreg, given to
-- telecallers and the RM team (and head office).
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS reg_request_by uuid REFERENCES users(id);
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS reg_request_at timestamptz;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS reg_request_to uuid REFERENCES users(id);
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS reg_request_note text;
CREATE INDEX IF NOT EXISTS enquiries_reg_request_idx ON enquiries (branch_id, reg_request_at) WHERE reg_request_at IS NOT NULL;
-- who a registration counts for in Team Progress (null: everyone who had the lead, as before)
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS credit_to uuid REFERENCES users(id);

UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['enquiry:reqreg']) AS x ORDER BY x)
WHERE key IN ('super_admin', 'telecaller', 'rm_team');
