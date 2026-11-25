-- An employee under admin (core, 0146) is hidden from HR. HR still sees one thing about them: whether they are present
-- today - their name, code and present yes / no; no times, pictures, leaves or anything else. For someone with "See"
-- on Staff Attendance (staff:read), of their own branch (head office: any).
-- sup: the caller's head-office flag (passed in: inside, the function reads as head office)
CREATE OR REPLACE FUNCTION hr_core_today(b uuid, sup boolean) RETURNS TABLE (user_id uuid, name text, emp_code text, present boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS
  $$ SELECT e.user_id, u.name, e.emp_code,
       EXISTS (SELECT 1 FROM hr_attendance a WHERE a.user_id = e.user_id AND a.day = (now() AT TIME ZONE 'Asia/Kolkata')::date
         AND (a.check_in IS NOT NULL AND (a.in_confirm_by IS NULL OR a.in_confirmed_at IS NOT NULL OR a.in_confirm_by > now()) OR a.marked_present))
     FROM hr_employees e JOIN users u ON u.id = e.user_id
     WHERE e.head_office AND e.is_active AND u.is_active AND u.deleted_at IS NULL AND e.branch_id = b
       AND app_has_perm('staff:read') AND (sup OR b = app_branch())
     ORDER BY u.name $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION hr_core_today(uuid, boolean) TO techcadd_app;
