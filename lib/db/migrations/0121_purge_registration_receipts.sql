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
