-- The branches an Online Academic Manager looks after. Head office picks them on the login (Users & Staff, shown when
-- a role with "Online students" (batch:online) is ticked): users.online_branch_ids, empty = every branch.
-- withTenant puts them in app.online_branches ("uuid,uuid"; '' = no limit, always '' for head office). With branches
-- picked, the person sees only the online students of those branches, the online batches holding them (or made in
-- them, or still empty), their classes, attendance and ratings, and so only the trainers of those batches. The students
-- and batches they teach themselves stay visible, as in 0176.
-- The helpers take the branches as a parameter, read by the caller before head office's view is taken inside (as
-- app_mode_in in 0170): inside them app.is_super is on, so the limit below lets everything through (no loop).

ALTER TABLE users ADD COLUMN IF NOT EXISTS online_branch_ids uuid[] NOT NULL DEFAULT '{}';--> statement-breakpoint

-- the branches this person's online work is limited to; empty = no limit (head office, or none picked)
CREATE OR REPLACE FUNCTION app_online_branches() RETURNS uuid[] LANGUAGE sql STABLE AS
  $$ SELECT CASE WHEN coalesce(current_setting('app.is_super', true), '') = 'true'
                   OR coalesce(current_setting('app.online_branches', true), '') = '' THEN '{}'::uuid[]
                 ELSE string_to_array(current_setting('app.online_branches', true), ',')::uuid[] END $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_branches() TO techcadd_app;--> statement-breakpoint

-- the online batches of these branches: made in one, holding a student of one, or with nobody in them yet
CREATE OR REPLACE FUNCTION app_online_batches_of(br uuid[]) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' SET app.online_branches = '' AS
  $$ SELECT b.id FROM batches b WHERE b.is_online AND (cardinality(br) = 0 OR b.branch_id = ANY (br)
       OR EXISTS (SELECT 1 FROM batch_members m JOIN registrations r ON r.id = m.registration_id WHERE m.batch_id = b.id AND r.branch_id = ANY (br))
       OR NOT EXISTS (SELECT 1 FROM batch_members m WHERE m.batch_id = b.id)) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_batches_of(uuid[]) TO techcadd_app;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_online_sessions_of(br uuid[]) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' SET app.online_branches = '' AS
  $$ SELECT s.id FROM class_sessions s WHERE s.batch_id IN (SELECT app_online_batches_of(br)) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_sessions_of(uuid[]) TO techcadd_app;--> statement-breakpoint

-- the online students (in an online batch, or registered in the Online mode) of these branches
CREATE OR REPLACE FUNCTION app_online_students_of(br uuid[]) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' SET app.online_branches = '' AS
  $$ SELECT m.registration_id FROM batch_members m JOIN batches b ON b.id = m.batch_id
     WHERE b.is_online AND (cardinality(br) = 0 OR m.registration_id IN (SELECT r.id FROM registrations r WHERE r.branch_id = ANY (br)))
     UNION
     SELECT r.id FROM registrations r JOIN lookups l ON l.id = r.class_mode_id
     WHERE l.kind = 'class_mode' AND lower(trim(l.value)) = 'online' AND r.deleted_at IS NULL
       AND (cardinality(br) = 0 OR r.branch_id = ANY (br)) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_students_of(uuid[]) TO techcadd_app;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_online_persons_of(br uuid[]) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' SET app.online_branches = '' AS
  $$ SELECT r.person_id FROM registrations r WHERE r.id IN (SELECT app_online_students_of(br)) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_persons_of(uuid[]) TO techcadd_app;--> statement-breakpoint

-- the names every rule already uses: now the caller's branches (none = every branch, as before)
CREATE OR REPLACE FUNCTION app_online_batches() RETURNS SETOF uuid LANGUAGE sql STABLE AS
  $$ SELECT app_online_batches_of(app_online_branches()) $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_online_sessions() RETURNS SETOF uuid LANGUAGE sql STABLE AS
  $$ SELECT app_online_sessions_of(app_online_branches()) $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_online_students() RETURNS SETOF uuid LANGUAGE sql STABLE AS
  $$ SELECT app_online_students_of(app_online_branches()) $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_online_persons() RETURNS SETOF uuid LANGUAGE sql STABLE AS
  $$ SELECT app_online_persons_of(app_online_branches()) $$;--> statement-breakpoint

-- the batches a person teaches (trainer, stand-in on a day, or lent from another branch), as 0176 for students
CREATE OR REPLACE FUNCTION app_taught_batches() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' SET app.online_branches = '' AS
  $$ SELECT b.id FROM batches b
     WHERE b.trainer_id = app_user()
        OR b.id IN (SELECT s.batch_id FROM class_sessions s WHERE s.stand_in_id = app_user())
        OR b.id IN (SELECT r.batch_id FROM trainer_requests r WHERE r.trainer_id = app_user() AND r.status = 'accepted') $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_taught_batches() TO techcadd_app;--> statement-breakpoint

-- the limit: also over what the home branch's own rules let through (a home branch not picked is not looked after)
DROP POLICY IF EXISTS registrations_online_branches ON registrations;--> statement-breakpoint
CREATE POLICY registrations_online_branches ON registrations AS RESTRICTIVE FOR ALL
  USING (cardinality(app_online_branches()) = 0 OR branch_id = ANY (app_online_branches()) OR id IN (SELECT app_taught_students()));--> statement-breakpoint
DROP POLICY IF EXISTS batches_online_branches ON batches;--> statement-breakpoint
CREATE POLICY batches_online_branches ON batches AS RESTRICTIVE FOR ALL
  USING (cardinality(app_online_branches()) = 0 OR NOT is_online OR id IN (SELECT app_online_batches()) OR id IN (SELECT app_taught_batches()));--> statement-breakpoint

-- who covers a branch's online students (0173): an Online Academic Manager whose picked branches hold it, or who has
-- none picked (every branch)
CREATE OR REPLACE FUNCTION app_online_covered(branch uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' SET app.online_branches = '' AS
  $$ SELECT EXISTS (
       SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.key = ur.role
       WHERE u.is_active AND u.deleted_at IS NULL AND r.kind <> 'super'
         AND 'batch:online' = ANY (r.permissions) AND 'registration:modeonline' = ANY (r.permissions)
         AND NOT ('registration:modeoffline' = ANY (r.permissions))
         AND (cardinality(u.online_branch_ids) = 0 OR branch = ANY (u.online_branch_ids))) $$;
