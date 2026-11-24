-- One source of truth for people: every staff login IS an employee. Users & Staff (and Bulk upload, branch set-up…)
-- make the person; the database gives them their HR profile here, whatever made them. Nothing else creates people.
--   * a staff role given to a login with a home branch -> its HR profile (employee code made from the branch code if
--     none: TST-001, TST-002…), unless the login only runs the attendance kiosk;
--   * the login moved to another branch -> the profile follows;
--   * switching off is the login's own (Users & Staff): an employee counts while the login is active.
-- Existing logins get their profile now.

CREATE OR REPLACE FUNCTION hr_next_code(b uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  prefix text := coalesce((SELECT upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g')) FROM branches WHERE id = b), 'EMP');
  n int := (SELECT count(*) FROM hr_employees WHERE branch_id = b) + 1;
  c text;
BEGIN
  LOOP
    c := prefix || '-' || lpad(n::text, 3, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM hr_employees WHERE lower(emp_code) = lower(c));
    n := n + 1;
  END LOOP;
  RETURN c;
END $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION hr_ensure_employee(u uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  b uuid;
BEGIN
  SELECT branch_id INTO b FROM users WHERE id = u AND deleted_at IS NULL;
  IF b IS NULL OR EXISTS (SELECT 1 FROM hr_employees WHERE user_id = u) THEN RETURN; END IF;
  -- a staff role other than the kiosk's own (students, partners and college contacts are not employees)
  IF NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.key = ur.role WHERE ur.user_id = u AND r.kind = 'staff' AND r.key <> 'attendance_kiosk') THEN RETURN; END IF;
  INSERT INTO hr_employees (user_id, branch_id, emp_code) VALUES (u, b, hr_next_code(b)) ON CONFLICT (user_id) DO NOTHING;
END $$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION hr_employee_from_role() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM hr_ensure_employee(NEW.user_id);
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER hr_employee_from_role AFTER INSERT ON user_roles FOR EACH ROW EXECUTE FUNCTION hr_employee_from_role();--> statement-breakpoint

CREATE OR REPLACE FUNCTION hr_employee_follows_branch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.branch_id IS NOT NULL AND NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN
    UPDATE hr_employees SET branch_id = NEW.branch_id, updated_at = now() WHERE user_id = NEW.id;
    PERFORM hr_ensure_employee(NEW.id); -- a login that had no branch before gets its profile now
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER hr_employee_follows_branch AFTER UPDATE OF branch_id ON users FOR EACH ROW EXECUTE FUNCTION hr_employee_follows_branch();--> statement-breakpoint

-- everyone already there
SELECT hr_ensure_employee(u.id) FROM users u WHERE u.deleted_at IS NULL AND u.branch_id IS NOT NULL ORDER BY u.created_at;
