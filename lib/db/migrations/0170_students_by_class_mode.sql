-- Students by class mode. Three new role ticks under Admissions: "Only these modes: Online / Offline / Hybrid". A role
-- with one or two of them ticked sees only the students (registrations) of those modes; none or all three = every
-- student, as before; head office always sees everyone. withTenant puts the ticked modes in app.class_modes
-- ("online,hybrid"; '' = no limit). A student in an online batch stays visible to whoever runs online batches.
-- The Virtual Academic Manager gets "Online", and with "Online students" (batch:online) now sees the Online students of
-- every branch, not only those already put in an online batch, so they can be put in one.

-- the modes this person is limited to, lower case; empty = no limit
CREATE OR REPLACE FUNCTION app_class_modes() RETURNS text[] LANGUAGE sql STABLE AS
  $$ SELECT CASE WHEN coalesce(current_setting('app.class_modes', true), '') = '' THEN '{}'::text[]
                 ELSE string_to_array(current_setting('app.class_modes', true), ',') END $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_class_modes() TO techcadd_app;--> statement-breakpoint

-- is this class mode one of these? (reads lookups as head office, with no mode limit inside: no loop). The modes are
-- passed in, read by the caller before the limit is lifted here.
CREATE OR REPLACE FUNCTION app_mode_in(mode_id uuid, modes text[]) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' AS
  $$ SELECT EXISTS (SELECT 1 FROM lookups l WHERE l.id = mode_id AND l.kind = 'class_mode' AND lower(trim(l.value)) = ANY (modes)) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_mode_in(uuid, text[]) TO techcadd_app;--> statement-breakpoint

-- the students taught online: in an online batch (as before) or registered in the Online class mode
CREATE OR REPLACE FUNCTION app_online_students() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' AS
  $$ SELECT m.registration_id FROM batch_members m JOIN batches b ON b.id = m.batch_id WHERE b.is_online
     UNION
     SELECT r.id FROM registrations r JOIN lookups l ON l.id = r.class_mode_id
     WHERE l.kind = 'class_mode' AND lower(trim(l.value)) = 'online' AND r.deleted_at IS NULL $$;--> statement-breakpoint

-- the people behind them (same as 0167, now also with no mode limit inside, so a person of an online batch is found
-- whatever their class mode)
CREATE OR REPLACE FUNCTION app_online_persons() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' AS
  $$ SELECT r.person_id FROM registrations r WHERE r.id IN (SELECT app_online_students()) $$;--> statement-breakpoint

-- the limit itself: a RESTRICTIVE rule, so it narrows what every other rule on registrations lets through
CREATE POLICY registrations_class_mode ON registrations AS RESTRICTIVE FOR ALL
  USING (cardinality(app_class_modes()) = 0 OR app_mode_in(class_mode_id, app_class_modes())
    OR (app_batch_online() AND id IN (SELECT app_online_students())));--> statement-breakpoint

UPDATE roles SET permissions = array_append(permissions, 'registration:modeonline')
WHERE key = 'virtual_academic_manager' AND NOT ('registration:modeonline' = ANY(permissions));
