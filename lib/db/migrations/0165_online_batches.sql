-- Online batches: a batch can be online (for students across all branches) or the default offline
-- (classroom, branch-specific). The Virtual Academic Manager works only with online batches;
-- a branch's Academic Manager works with the branch's offline (and, if given batch:online, online) batches.
ALTER TABLE batches ADD COLUMN is_online boolean NOT NULL DEFAULT false;
CREATE INDEX batches_online_idx ON batches (is_online) WHERE is_online AND deleted_at IS NULL;
--> statement-breakpoint
-- Session variable: does the current user manage online batches across all branches?
CREATE OR REPLACE FUNCTION app_batch_online() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(current_setting('app.batch_online', true), 'false') = 'true' $$;
GRANT EXECUTE ON FUNCTION app_batch_online() TO techcadd_app;
--> statement-breakpoint
-- RLS: online batches (and their related rows) are visible to anyone with the online-batch flag,
-- regardless of branch. These are permissive policies that OR with the existing branch-scoped ones.
CREATE POLICY batches_online ON batches FOR ALL
  USING (is_online AND app_batch_online())
  WITH CHECK (is_online AND app_batch_online());
--> statement-breakpoint
CREATE POLICY batch_members_online ON batch_members FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online));
--> statement-breakpoint
CREATE POLICY class_sessions_online ON class_sessions FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online));
--> statement-breakpoint
CREATE POLICY attendance_online ON attendance FOR ALL
  USING (app_batch_online() AND session_id IN (SELECT id FROM class_sessions WHERE batch_id IN (SELECT id FROM batches WHERE is_online)))
  WITH CHECK (app_batch_online() AND session_id IN (SELECT id FROM class_sessions WHERE batch_id IN (SELECT id FROM batches WHERE is_online)));
--> statement-breakpoint
CREATE POLICY batch_topics_online ON batch_topics FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online));
--> statement-breakpoint
CREATE POLICY tests_online ON tests FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online));
--> statement-breakpoint
CREATE POLICY notes_online ON notes FOR ALL
  USING (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online))
  WITH CHECK (app_batch_online() AND batch_id IN (SELECT id FROM batches WHERE is_online));
--> statement-breakpoint
CREATE POLICY assessments_online ON assessments FOR ALL
  USING (app_batch_online() AND registration_id IN (SELECT registration_id FROM batch_members WHERE batch_id IN (SELECT id FROM batches WHERE is_online)))
  WITH CHECK (app_batch_online() AND registration_id IN (SELECT registration_id FROM batch_members WHERE batch_id IN (SELECT id FROM batches WHERE is_online)));
--> statement-breakpoint
-- The roster joins registrations and persons of students from other branches in online batches.
CREATE POLICY registrations_online ON registrations FOR SELECT
  USING (app_batch_online() AND id IN (SELECT registration_id FROM batch_members WHERE batch_id IN (SELECT id FROM batches WHERE is_online)));
--> statement-breakpoint
CREATE POLICY persons_online ON persons FOR SELECT
  USING (app_batch_online() AND id IN (
    SELECT r.person_id FROM registrations r
    WHERE r.id IN (SELECT registration_id FROM batch_members WHERE batch_id IN (SELECT id FROM batches WHERE is_online))
  ));
--> statement-breakpoint
CREATE POLICY class_holidays_online ON class_holidays FOR ALL
  USING (app_batch_online() AND (batch_id IS NULL OR batch_id IN (SELECT id FROM batches WHERE is_online)))
  WITH CHECK (app_batch_online());
--> statement-breakpoint
-- The online-batch user needs to see branch names (for batches from other branches).
CREATE POLICY branches_online ON branches FOR SELECT USING (app_batch_online());
