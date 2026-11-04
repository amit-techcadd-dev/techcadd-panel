-- Letter templates get their own ticks: See, Add, Edit, Delete (they rode on setting:letters, and only head office could
-- write them). A company's Standard is one row made by saving it and removed by resetting it: both are "Edit".
DROP POLICY IF EXISTS letter_templates_write ON letter_templates;--> statement-breakpoint
CREATE POLICY letter_templates_add ON letter_templates FOR INSERT
  WITH CHECK (app_is_super() OR app_has_perm('lettertemplate:create') OR (app_has_perm('lettertemplate:update') AND lower(name) = 'standard'));--> statement-breakpoint
CREATE POLICY letter_templates_edit ON letter_templates FOR UPDATE
  USING (app_is_super() OR app_has_perm('lettertemplate:update'))
  WITH CHECK (app_is_super() OR app_has_perm('lettertemplate:update'));--> statement-breakpoint
CREATE POLICY letter_templates_remove ON letter_templates FOR DELETE
  USING (app_is_super() OR app_has_perm('lettertemplate:delete') OR (app_has_perm('lettertemplate:update') AND lower(name) = 'standard'));--> statement-breakpoint
-- Every role keeps what it could do: whoever held the old tick gets all four.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['lettertemplate:read', 'lettertemplate:create', 'lettertemplate:update', 'lettertemplate:delete']) AS x ORDER BY x)
WHERE key = 'super_admin' OR 'setting:letters' = ANY(permissions);
