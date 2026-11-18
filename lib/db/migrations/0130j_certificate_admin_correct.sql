-- Head office may correct a certificate after it is printed (locked): "Correct after printing" (certificate:update,
-- head office only). Same number, link and QR; it is printed again. Everyone else still revokes and issues again.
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
     AND (OLD.is_revoked OR (OLD.locked_at IS NOT NULL AND NOT app_is_super()))
     THEN RAISE EXCEPTION 'this certificate is locked: only head office can correct it now'; END IF;
  IF OLD.locked_at IS NOT NULL AND NEW.locked_at IS DISTINCT FROM OLD.locked_at THEN RAISE EXCEPTION 'a locked certificate stays locked'; END IF;
  IF OLD.is_revoked AND NOT NEW.is_revoked THEN RAISE EXCEPTION 'a revoked certificate cannot be un-revoked: issue a new one'; END IF;
  IF OLD.is_revoked AND (NEW.revoked_reason IS DISTINCT FROM OLD.revoked_reason OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by)
     THEN RAISE EXCEPTION 'the certificate is already revoked'; END IF;
  IF NEW.is_revoked AND NOT OLD.is_revoked AND NOT app_is_super() THEN RAISE EXCEPTION 'only head office can revoke a certificate'; END IF;
  IF NEW.verification_sig IS DISTINCT FROM OLD.verification_sig AND NOT app_is_super() THEN RAISE EXCEPTION 'only head office can adopt a certificate'; END IF;
  RETURN NEW; END $$;--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['certificate:update']) AS x ORDER BY x)
WHERE key = 'super_admin';
