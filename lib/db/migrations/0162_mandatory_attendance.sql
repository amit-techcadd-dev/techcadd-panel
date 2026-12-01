-- Mandatory attendance for every role including super_admin. The trigger hr_ensure_employee() created HR profiles only
-- for kind = 'staff'; now it also creates them for kind = 'super' (super admin), so they mark attendance like everyone.
-- Super admin's attendance is visible only to other super admins (filtered in the application, not RLS).

CREATE OR REPLACE FUNCTION hr_ensure_employee(u uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  b uuid;
BEGIN
  SELECT branch_id INTO b FROM users WHERE id = u AND deleted_at IS NULL;
  IF b IS NULL OR EXISTS (SELECT 1 FROM hr_employees WHERE user_id = u) THEN RETURN; END IF;
  -- staff and super roles get an HR profile (students, partners and college contacts are not employees)
  IF NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.key = ur.role WHERE ur.user_id = u AND r.kind IN ('staff', 'super') AND r.key <> 'attendance_kiosk') THEN RETURN; END IF;
  INSERT INTO hr_employees (user_id, branch_id, emp_code) VALUES (u, b, hr_next_code(b)) ON CONFLICT (user_id) DO NOTHING;
END $$;--> statement-breakpoint

-- give existing super admins (who have a branch) their HR profile now
SELECT hr_ensure_employee(u.id) FROM users u
  JOIN user_roles ur ON ur.user_id = u.id
  JOIN roles r ON r.key = ur.role AND r.kind = 'super'
WHERE u.deleted_at IS NULL AND u.branch_id IS NOT NULL
ORDER BY u.created_at;
