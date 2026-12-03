-- A login limited to some class modes (0170: the Online Academic Manager sees only Online students) who also teaches
-- found their own batch empty: the offline students they teach were hidden. The students of the batches a person
-- teaches (as its trainer, as a stand-in on a day, or lent from another branch) are always visible to them.
CREATE OR REPLACE FUNCTION app_taught_students() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' AS
  $$ SELECT m.registration_id FROM batch_members m JOIN batches b ON b.id = m.batch_id
     WHERE b.trainer_id = app_user()
        OR b.id IN (SELECT s.batch_id FROM class_sessions s WHERE s.stand_in_id = app_user())
        OR b.id IN (SELECT r.batch_id FROM trainer_requests r WHERE r.trainer_id = app_user() AND r.status = 'accepted') $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_taught_students() TO techcadd_app;--> statement-breakpoint

DROP POLICY registrations_class_mode ON registrations;--> statement-breakpoint
CREATE POLICY registrations_class_mode ON registrations AS RESTRICTIVE FOR ALL
  USING (cardinality(app_class_modes()) = 0 OR app_mode_in(class_mode_id, app_class_modes())
    OR (app_batch_online() AND id IN (SELECT app_online_students()))
    OR id IN (SELECT app_taught_students()));
