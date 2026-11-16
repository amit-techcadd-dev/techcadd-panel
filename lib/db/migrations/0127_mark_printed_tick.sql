-- New tick printing:complete ("Mark printed"): mark a certificate printed without downloading it (printed elsewhere, or
-- a pile printed before the queue existed), one, the ones picked, or every one waiting. It is given to every role that
-- could already download to print (printing:update: head office, branch managers, the Printing role), and the database
-- lets either tick write a print record.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['printing:complete']) AS x ORDER BY x)
WHERE key = 'super_admin' OR 'printing:update' = ANY(permissions);--> statement-breakpoint
DROP POLICY IF EXISTS certificate_prints_add ON certificate_prints;--> statement-breakpoint
CREATE POLICY certificate_prints_add ON certificate_prints FOR INSERT WITH CHECK (app_role() <> 'student' AND (app_is_super() OR branch_id = app_branch())
  AND (app_has_perm('printing:update') OR app_has_perm('printing:complete')) AND printed_by = app_user());
