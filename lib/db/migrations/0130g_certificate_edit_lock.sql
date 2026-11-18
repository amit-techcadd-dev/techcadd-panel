-- A certificate shows in the student's portal as soon as it is issued, but stays open to correction until it is locked:
-- the course name, the tools / modules, and the dates and hours it prints (issued_on, joined_on, ended_on, hours: null =
-- the issue date / the registration's own). Printing it (Print Certificates: a download or "mark printed") locks it by
-- itself, or someone who issues certificates locks it by hand. Once locked nothing printed changes: revoke it and issue
-- again. The number, the link (verification hash) and the issue moment never change, so the QR keeps working.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS locked_at timestamptz;--> statement-breakpoint
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS locked_by uuid REFERENCES users(id);--> statement-breakpoint
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS issued_on date;--> statement-breakpoint
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS joined_on date;--> statement-breakpoint
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS ended_on date;--> statement-breakpoint
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS hours integer CHECK (hours IS NULL OR hours BETWEEN 1 AND 10000);--> statement-breakpoint

CREATE OR REPLACE FUNCTION certificates_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('app.purging', true), '') = 'on' AND current_user <> 'techcadd_app' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'certificates cannot be deleted';
  END IF;
  IF NEW.cert_no <> OLD.cert_no OR NEW.verification_hash <> OLD.verification_hash OR NEW.registration_id <> OLD.registration_id
     OR NEW.issued_at <> OLD.issued_at OR NEW.branch_id <> OLD.branch_id
     THEN RAISE EXCEPTION 'certificates are immutable (only revocation may change)'; END IF;
  -- what it prints: only while it is not locked (nor revoked)
  IF (NEW.course_title IS DISTINCT FROM OLD.course_title OR NEW.tools IS DISTINCT FROM OLD.tools OR NEW.tools_label IS DISTINCT FROM OLD.tools_label
      OR NEW.issued_on IS DISTINCT FROM OLD.issued_on OR NEW.joined_on IS DISTINCT FROM OLD.joined_on OR NEW.ended_on IS DISTINCT FROM OLD.ended_on
      OR NEW.hours IS DISTINCT FROM OLD.hours)
     AND (OLD.locked_at IS NOT NULL OR OLD.is_revoked)
     THEN RAISE EXCEPTION 'this certificate is locked: revoke it and issue it again to change it'; END IF;
  IF OLD.locked_at IS NOT NULL AND NEW.locked_at IS DISTINCT FROM OLD.locked_at THEN RAISE EXCEPTION 'a locked certificate stays locked'; END IF;
  IF OLD.is_revoked AND NOT NEW.is_revoked THEN RAISE EXCEPTION 'a revoked certificate cannot be un-revoked: issue a new one'; END IF;
  IF OLD.is_revoked AND (NEW.revoked_reason IS DISTINCT FROM OLD.revoked_reason OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by)
     THEN RAISE EXCEPTION 'the certificate is already revoked'; END IF;
  IF NEW.is_revoked AND NOT OLD.is_revoked AND NOT app_is_super() THEN RAISE EXCEPTION 'only head office can revoke a certificate'; END IF;
  IF NEW.verification_sig IS DISTINCT FROM OLD.verification_sig AND NOT app_is_super() THEN RAISE EXCEPTION 'only head office can adopt a certificate'; END IF;
  RETURN NEW; END $$;--> statement-breakpoint

-- certificates printed already are locked from their first print
UPDATE certificates c SET locked_at = p.at, locked_by = p.by
FROM (SELECT DISTINCT ON (certificate_id) certificate_id, printed_at AS at, printed_by AS by FROM certificate_prints ORDER BY certificate_id, printed_at) p
WHERE p.certificate_id = c.id AND c.locked_at IS NULL;--> statement-breakpoint

-- printing locks it (every way a print is recorded inserts here)
CREATE OR REPLACE FUNCTION lock_printed_certificate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$ BEGIN
  UPDATE certificates SET locked_at = NEW.printed_at, locked_by = NEW.printed_by WHERE id = NEW.certificate_id AND locked_at IS NULL;
  RETURN NEW; END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS certificate_prints_lock ON certificate_prints;--> statement-breakpoint
CREATE TRIGGER certificate_prints_lock AFTER INSERT ON certificate_prints FOR EACH ROW EXECUTE FUNCTION lock_printed_certificate();--> statement-breakpoint
GRANT UPDATE (course_title, tools, tools_label, issued_on, joined_on, ended_on, hours, locked_at, locked_by) ON certificates TO techcadd_app;
