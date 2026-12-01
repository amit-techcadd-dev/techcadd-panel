-- Super admin attendance: a super admin without a home branch (users.branch_id NULL) can now mark
-- attendance. hr_ensure_employee picks the first active branch when the user has no branch.
-- phoneTap auto-creates the profile for super_admin on first check-in.

CREATE OR REPLACE FUNCTION hr_ensure_employee(u uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  b uuid;
  is_super boolean;
BEGIN
  SELECT branch_id INTO b FROM users WHERE id = u AND deleted_at IS NULL;
  IF EXISTS (SELECT 1 FROM hr_employees WHERE user_id = u) THEN RETURN; END IF;
  -- super admin without a branch: pick the first active branch
  IF b IS NULL THEN
    SELECT 1 INTO is_super FROM user_roles ur JOIN roles r ON r.key = ur.role WHERE ur.user_id = u AND r.kind = 'super' LIMIT 1;
    IF is_super THEN
      SELECT id INTO b FROM branches WHERE is_active ORDER BY created_at LIMIT 1;
    END IF;
    IF b IS NULL THEN RETURN; END IF;
  END IF;
  -- staff and super roles get an HR profile (students, partners and college contacts are not employees)
  IF NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.key = ur.role WHERE ur.user_id = u AND r.kind IN ('staff', 'super') AND r.key <> 'attendance_kiosk') THEN RETURN; END IF;
  -- super admin: head_office = true (allow it past the trigger by setting app.role = system)
  IF coalesce(is_super, false) THEN
    PERFORM set_config('app.role', 'system', true);
    INSERT INTO hr_employees (user_id, branch_id, emp_code, head_office) VALUES (u, b, hr_next_code(b), true) ON CONFLICT (user_id) DO NOTHING;
    PERFORM set_config('app.role', '', true);
  ELSE
    INSERT INTO hr_employees (user_id, branch_id, emp_code, head_office) VALUES (u, b, hr_next_code(b), false) ON CONFLICT (user_id) DO NOTHING;
  END IF;
END $$;
--> statement-breakpoint
-- allow head_office = true past the trigger for the backfill (same GUCs that withSystem sets at runtime)
SELECT set_config('app.role', 'system', true), set_config('app.is_super', 'true', true);
--> statement-breakpoint
-- give existing super admins without a branch their HR profile now
SELECT hr_ensure_employee(u.id) FROM users u
  JOIN user_roles ur ON ur.user_id = u.id
  JOIN roles r ON r.key = ur.role AND r.kind = 'super'
WHERE u.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM hr_employees WHERE user_id = u.id)
ORDER BY u.created_at;
