-- 1. A batch has no syllabus of its own any more: each student follows the syllabus of THEIR course, and every tick a
--    trainer makes is kept on the student (student_topic_marks: the day, the batch, the trainer). So a student moved
--    to another batch, trainer or branch takes all of it along, and a CAD trainer teaching a web student ticks the
--    web topics. The ticks made so far for a whole batch (batch_topics) are written on each student of the batch
--    (now or before: attended its classes, or taken out of it), only for topics of the student's own course (a
--    student with no course of their own: the batch's course, as before). Then the view reads the students' ticks only.
--    Batches lose their course (it is in the audit log);
--    batch_topics stays, unread, as the record of what was there.
SELECT set_config('app.role', 'system', true), set_config('app.is_super', 'true', true);--> statement-breakpoint
INSERT INTO student_topic_marks (registration_id, topic_id, branch_id, batch_id, covered_on, marked_by)
SELECT DISTINCT ON (w.registration_id, bt.topic_id) w.registration_id, bt.topic_id, r.branch_id, bt.batch_id, bt.covered_on, bt.marked_by
FROM batch_topics bt
  JOIN batches b ON b.id = bt.batch_id
  JOIN (
    SELECT batch_id, registration_id FROM batch_members
    UNION SELECT s.batch_id, a.registration_id FROM attendance a JOIN class_sessions s ON s.id = a.session_id
    UNION SELECT l.entity_id::uuid, (l.before->>'registrationId')::uuid FROM audit_logs l
      WHERE l.entity = 'batch' AND l.action = 'remove_member' AND l.before->>'registrationId' ~ '^[0-9a-f-]{36}$' AND l.entity_id ~ '^[0-9a-f-]{36}$'
  ) w ON w.batch_id = bt.batch_id
  JOIN registrations r ON r.id = w.registration_id
  JOIN course_topics t ON t.id = bt.topic_id AND t.course_id = coalesce(r.course_id, b.course_id)
ORDER BY w.registration_id, bt.topic_id, bt.covered_on
ON CONFLICT (registration_id, topic_id) DO NOTHING;--> statement-breakpoint
CREATE OR REPLACE VIEW v_trainer_topics WITH (security_invoker = true) AS
SELECT s.registration_id, s.topic_id, s.covered_on, s.batch_id FROM student_topic_marks s;--> statement-breakpoint
UPDATE batches SET course_id = NULL WHERE course_id IS NOT NULL;--> statement-breakpoint
DROP TRIGGER IF EXISTS batch_members_keep_topics ON batch_members;--> statement-breakpoint
DROP FUNCTION IF EXISTS batch_members_keep_topics();--> statement-breakpoint
-- the batch's remark (anything to note about it)
ALTER TABLE batches ADD COLUMN IF NOT EXISTS remark text CHECK (remark IS NULL OR length(remark) <= 300);--> statement-breakpoint

-- 1b. The batches a student was in before (moved to another batch / trainer / branch, or taken out): their group
--    notes and tests stay readable to the student, as their attendance, marks and syllabus stay theirs. A student
--    leaving a batch is written here (trigger); the moves before now come from the audit log and the classes attended.
CREATE TABLE IF NOT EXISTS batch_member_history (
  batch_id uuid NOT NULL REFERENCES batches(id),
  registration_id uuid NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  joined_at timestamptz,
  left_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch_id, registration_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS batch_member_history_reg_idx ON batch_member_history (registration_id);--> statement-breakpoint
-- read and written only by the functions below (no grant to the app)
ALTER TABLE batch_member_history ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO batch_member_history (batch_id, registration_id, left_at)
SELECT x.batch_id, x.registration_id, max(x.at) FROM (
  SELECT l.entity_id::uuid AS batch_id, (l.before->>'registrationId')::uuid AS registration_id, l.at FROM audit_logs l
    WHERE l.entity = 'batch' AND l.action = 'remove_member' AND l.before->>'registrationId' ~ '^[0-9a-f-]{36}$' AND l.entity_id ~ '^[0-9a-f-]{36}$'
  UNION ALL SELECT s.batch_id, a.registration_id, s.session_date::timestamptz FROM attendance a JOIN class_sessions s ON s.id = a.session_id
) x
WHERE EXISTS (SELECT 1 FROM batches b WHERE b.id = x.batch_id) AND EXISTS (SELECT 1 FROM registrations r WHERE r.id = x.registration_id)
  AND NOT EXISTS (SELECT 1 FROM batch_members m WHERE m.batch_id = x.batch_id AND m.registration_id = x.registration_id)
GROUP BY x.batch_id, x.registration_id
ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE OR REPLACE FUNCTION batch_members_history() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET app.is_super = 'true' AS $$
BEGIN
  INSERT INTO batch_member_history (batch_id, registration_id, joined_at, left_at) VALUES (OLD.batch_id, OLD.registration_id, OLD.joined_at, now())
  ON CONFLICT (batch_id, registration_id) DO UPDATE SET joined_at = excluded.joined_at, left_at = excluded.left_at;
  RETURN OLD;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS batch_members_history ON batch_members;--> statement-breakpoint
CREATE TRIGGER batch_members_history AFTER DELETE ON batch_members FOR EACH ROW EXECUTE FUNCTION batch_members_history();--> statement-breakpoint
-- the signed-in student's batches, now and before (with which registration)
CREATE OR REPLACE FUNCTION app_student_batches() RETURNS TABLE (batch_id uuid, registration_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET app.is_super = 'true' AS $$
  SELECT m.batch_id, m.registration_id FROM batch_members m JOIN registrations r ON r.id = m.registration_id WHERE r.person_id = app_person()
  UNION
  SELECT h.batch_id, h.registration_id FROM batch_member_history h JOIN registrations r ON r.id = h.registration_id WHERE r.person_id = app_person()
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_student_batches() TO techcadd_app;--> statement-breakpoint
-- also a batch of another branch the student was moved out of
DROP POLICY IF EXISTS notes_student ON notes;--> statement-breakpoint
CREATE POLICY notes_student ON notes FOR SELECT USING (app_role() = 'student' AND batch_id IN (SELECT batch_id FROM app_student_batches()));--> statement-breakpoint
DROP POLICY IF EXISTS tests_student ON tests;--> statement-breakpoint
CREATE POLICY tests_student ON tests FOR SELECT USING (app_role() = 'student' AND batch_id IN (SELECT batch_id FROM app_student_batches()));--> statement-breakpoint
DROP POLICY IF EXISTS student_own ON notes;--> statement-breakpoint
CREATE POLICY student_own ON notes AS RESTRICTIVE FOR ALL USING (app_role() <> 'student' OR (share_students AND deleted_at IS NULL AND batch_id IN (SELECT batch_id FROM app_student_batches()))) WITH CHECK (app_role() <> 'student');--> statement-breakpoint
DROP POLICY IF EXISTS student_own ON tests;--> statement-breakpoint
CREATE POLICY student_own ON tests AS RESTRICTIVE FOR ALL USING (app_role() <> 'student' OR batch_id IN (SELECT batch_id FROM app_student_batches())) WITH CHECK (app_role() <> 'student');--> statement-breakpoint

-- 2. "Change trainer": the trainer of a batch asks for a student of it to go to another trainer. The academic manager
--    (Batches: add / remove students) moves the student into another batch (another trainer, also of another branch
--    for whoever reaches it), or turns it down. The next trainer can ask again later (back to the first, or anyone).
--    Belongs to the student's branch; the trainer who sent it always sees it; whoever runs online batches sees those
--    of online students (as class_time_requests, 0174).
CREATE TABLE IF NOT EXISTS trainer_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  registration_id uuid NOT NULL REFERENCES registrations(id),
  batch_id uuid NOT NULL REFERENCES batches(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  note text CHECK (note IS NULL OR length(note) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'moved', 'rejected', 'cancelled')),
  to_batch_id uuid REFERENCES batches(id),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS trainer_change_requests_one_open ON trainer_change_requests (registration_id) WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS trainer_change_requests_branch_idx ON trainer_change_requests (branch_id, status);--> statement-breakpoint
ALTER TABLE trainer_change_requests ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE trainer_change_requests FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY trainer_change_requests_scope ON trainer_change_requests FOR ALL
  USING (app_is_super() OR branch_id = app_branch() OR requested_by = app_user() OR (app_batch_online() AND registration_id IN (SELECT app_online_students())))
  WITH CHECK (app_is_super() OR branch_id = app_branch() OR requested_by = app_user() OR (app_batch_online() AND registration_id IN (SELECT app_online_students())));--> statement-breakpoint
CREATE POLICY no_students ON trainer_change_requests AS RESTRICTIVE FOR ALL USING (app_role() <> 'student') WITH CHECK (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON trainer_change_requests TO techcadd_app;
