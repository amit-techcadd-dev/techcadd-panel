-- Online Academic Managers: the class modes a person may see (0170) were looked up student by student through
-- app_mode_in, about 70 ms for every list or counter that reads registrations. The modes are a handful of rows: read
-- them once (app_mode_ids) and compare. Who sees which student does not change; a student without a class mode is
-- matched by neither form.
CREATE OR REPLACE FUNCTION app_mode_ids(modes text[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp SET "app.is_super" = 'true' SET "app.own_only" = 'false' SET "app.batch_online" = 'false' SET "app.class_modes" = ''
AS $$ SELECT l.id FROM lookups l WHERE l.kind = 'class_mode' AND lower(trim(l.value)) = ANY (modes) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_mode_ids(text[]) TO techcadd_app;--> statement-breakpoint

ALTER POLICY registrations_class_mode ON registrations USING (
  cardinality((SELECT app_class_modes())) = 0
  OR class_mode_id IN (SELECT app_mode_ids((SELECT app_class_modes())))
  OR ((SELECT app_batch_online()) AND id IN (SELECT app_online_students()))
  OR id IN (SELECT app_taught_students())
);
