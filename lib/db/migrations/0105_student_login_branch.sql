-- A student's portal login belongs to the student's branch, whoever made it: the branch resets its password and turns
-- it off / on (on the Students screen), also when head office made it. A staff login head office made, and any
-- head-office login, is still changed only by head office; moving a login to another branch still needs head office.
CREATE OR REPLACE FUNCTION users_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  only_student boolean := OLD.branch_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = OLD.id)
    AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.key = ur.role WHERE ur.user_id = OLD.id AND r.kind <> 'student');
BEGIN
  IF app_is_super() OR app_db_owner() OR OLD.id = app_user() THEN RETURN NEW; END IF;
  IF NOT only_student
     AND (NOT OLD.branch_made OR OLD.branch_id IS NULL OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.key = ur.role WHERE ur.user_id = OLD.id AND r.kind = 'super'))
     AND (NEW.password_hash, NEW.email, NEW.is_active, NEW.deleted_at, NEW.branch_id, NEW.branch_made, NEW.must_change_password, NEW.password_changed_at, NEW.two_factor_email)
         IS DISTINCT FROM (OLD.password_hash, OLD.email, OLD.is_active, OLD.deleted_at, OLD.branch_id, OLD.branch_made, OLD.must_change_password, OLD.password_changed_at, OLD.two_factor_email) THEN
    RAISE EXCEPTION 'Head office made this login, so only head office can change it';
  END IF;
  IF NEW.branch_made IS DISTINCT FROM OLD.branch_made OR NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN
    RAISE EXCEPTION 'Only head office can move a login to another branch';
  END IF;
  RETURN NEW;
END $$;
