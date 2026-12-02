-- 0165's online-batch rules read batches / batch_members / class_sessions from inside other tables' rules, while
-- batches (student rule) reads batch_members and batch_members (student rule) reads registrations: Postgres refuses such
-- a loop ("infinite recursion detected in policy for relation batches") for EVERY query on batches, batch_members,
-- class_sessions, attendance, tests, notes, batch_topics, assessments, registrations and persons, even with the online
-- flag off (the live dashboard, registrations, students and classes all failed). As 0077 did for own work, the rules
-- now ask helper functions (read as head office, own work and online off inside) instead of the tables themselves.

-- the online batches
CREATE OR REPLACE FUNCTION app_online_batches() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' AS
  $$ SELECT b.id FROM batches b WHERE b.is_online $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_batches() TO techcadd_app;--> statement-breakpoint
-- the classes of the online batches
CREATE OR REPLACE FUNCTION app_online_sessions() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' AS
  $$ SELECT s.id FROM class_sessions s JOIN batches b ON b.id = s.batch_id WHERE b.is_online $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_sessions() TO techcadd_app;--> statement-breakpoint
-- the students (registrations) in the online batches
CREATE OR REPLACE FUNCTION app_online_students() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' AS
  $$ SELECT m.registration_id FROM batch_members m JOIN batches b ON b.id = m.batch_id WHERE b.is_online $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_students() TO techcadd_app;--> statement-breakpoint
-- the people behind those students
CREATE OR REPLACE FUNCTION app_online_persons() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' AS
  $$ SELECT r.person_id FROM registrations r WHERE r.id IN (SELECT app_online_students()) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_persons() TO techcadd_app;--> statement-breakpoint

DROP POLICY batch_members_online ON batch_members;--> statement-breakpoint
CREATE POLICY batch_members_online ON batch_members FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT app_online_batches()))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT app_online_batches()));--> statement-breakpoint
DROP POLICY class_sessions_online ON class_sessions;--> statement-breakpoint
CREATE POLICY class_sessions_online ON class_sessions FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT app_online_batches()))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT app_online_batches()));--> statement-breakpoint
DROP POLICY attendance_online ON attendance;--> statement-breakpoint
CREATE POLICY attendance_online ON attendance FOR ALL
  USING (app_batch_online() AND session_id IN (SELECT app_online_sessions()))
  WITH CHECK (app_batch_online() AND session_id IN (SELECT app_online_sessions()));--> statement-breakpoint
DROP POLICY batch_topics_online ON batch_topics;--> statement-breakpoint
CREATE POLICY batch_topics_online ON batch_topics FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT app_online_batches()))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT app_online_batches()));--> statement-breakpoint
DROP POLICY tests_online ON tests;--> statement-breakpoint
CREATE POLICY tests_online ON tests FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT app_online_batches()))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT app_online_batches()));--> statement-breakpoint
DROP POLICY notes_online ON notes;--> statement-breakpoint
CREATE POLICY notes_online ON notes FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT app_online_batches()))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT app_online_batches()));--> statement-breakpoint
DROP POLICY assessments_online ON assessments;--> statement-breakpoint
CREATE POLICY assessments_online ON assessments FOR ALL
  USING (app_batch_online() AND registration_id IN (SELECT app_online_students()))
  WITH CHECK (app_batch_online() AND registration_id IN (SELECT app_online_students()));--> statement-breakpoint
DROP POLICY registrations_online ON registrations;--> statement-breakpoint
CREATE POLICY registrations_online ON registrations FOR SELECT
  USING (app_batch_online() AND id IN (SELECT app_online_students()));--> statement-breakpoint
DROP POLICY persons_online ON persons;--> statement-breakpoint
CREATE POLICY persons_online ON persons FOR SELECT
  USING (app_batch_online() AND id IN (SELECT app_online_persons()));--> statement-breakpoint
DROP POLICY class_holidays_online ON class_holidays;--> statement-breakpoint
CREATE POLICY class_holidays_online ON class_holidays FOR ALL
  USING (app_batch_online() AND (batch_id IS NULL OR batch_id IN (SELECT app_online_batches())))
  WITH CHECK (app_batch_online());
