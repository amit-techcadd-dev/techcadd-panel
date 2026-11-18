-- "See staff performance" (report:staff): open a staff member's page from Users & Staff - their leads, admissions,
-- money collected (with "See money"), RM hand-outs, classes, syllabus, project help, students and ratings (with
-- "See class ratings"). Given to head office and every branch manager role.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['report:staff']) AS x ORDER BY x)
WHERE key IN ('super_admin', 'branch_manager');
