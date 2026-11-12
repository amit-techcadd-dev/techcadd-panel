-- A deleted registration is removed for good (the Recycle Bin's 30-day clean-up / Delete for good) with all its money:
-- its receipts go too. Only that purge may delete a receipt (the owner connection with app.purging on, as for the other
-- history tables in 0057); the app login still never can, and a receipt still never changes.
CREATE OR REPLACE FUNCTION receipts_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('app.purging', true), '') = 'on' AND current_user <> 'techcadd_app' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'receipts cannot be deleted';
  END IF;
  IF NEW.receipt_no <> OLD.receipt_no OR NEW.payment_id <> OLD.payment_id OR NEW.branch_id <> OLD.branch_id THEN RAISE EXCEPTION 'receipts are immutable'; END IF;
  RETURN NEW; END $$;
--> statement-breakpoint
-- The same for a deleted registration's certificate (revoked when the registration was deleted): the guard of 0109,
-- with only that purge allowed to delete it.
CREATE OR REPLACE FUNCTION certificates_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('app.purging', true), '') = 'on' AND current_user <> 'techcadd_app' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'certificates cannot be deleted';
  END IF;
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
