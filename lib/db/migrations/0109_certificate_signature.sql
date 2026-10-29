-- A certificate whose verification link was not made by this server (e.g. rows brought in straight into the database)
-- can be adopted by head office: the server signs the row as it stands (number, student, date and its link) into
-- verification_sig, so its existing link verifies; a later change to the row still fails the check.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS verification_sig text;--> statement-breakpoint
GRANT UPDATE (verification_sig) ON certificates TO techcadd_app;
--> statement-breakpoint
-- the same guard as before (0078), and only head office sets the adoption signature
CREATE OR REPLACE FUNCTION certificates_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'certificates cannot be deleted'; END IF;
  IF NEW.cert_no <> OLD.cert_no OR NEW.verification_hash <> OLD.verification_hash OR NEW.registration_id <> OLD.registration_id
     OR NEW.issued_at <> OLD.issued_at OR NEW.branch_id <> OLD.branch_id
     OR NEW.course_title IS DISTINCT FROM OLD.course_title OR NEW.tools IS DISTINCT FROM OLD.tools OR NEW.tools_label IS DISTINCT FROM OLD.tools_label
     THEN RAISE EXCEPTION 'certificates are immutable (only revocation may change)'; END IF;
  IF OLD.is_revoked AND NOT NEW.is_revoked THEN RAISE EXCEPTION 'a revoked certificate cannot be un-revoked: issue a new one'; END IF;
  IF OLD.is_revoked AND (NEW.revoked_reason IS DISTINCT FROM OLD.revoked_reason OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by)
     THEN RAISE EXCEPTION 'the certificate is already revoked'; END IF;
  IF NEW.is_revoked AND NOT OLD.is_revoked AND NOT app_is_super() THEN RAISE EXCEPTION 'only head office can revoke a certificate'; END IF;
  IF NEW.verification_sig IS DISTINCT FROM OLD.verification_sig AND NOT app_is_super() THEN RAISE EXCEPTION 'only head office can adopt a certificate'; END IF;
  RETURN NEW; END $$;
