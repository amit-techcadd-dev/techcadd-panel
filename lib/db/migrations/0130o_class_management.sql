-- Class Management:
-- 1. Syllabus per student. In one batch every student can be at a different topic (or even on a different course),
--    so the trainer can also tick a topic for one student (student_topic_marks), not only for the whole batch
--    (batch_topics). v_trainer_topics is "the trainer ticked this topic for this student", from either.
-- 2. Attendance counts from the student's joining date (joining date, else registration date): a class held before
--    they joined is not theirs. attendance.session_date (filled by a trigger) lets the views filter without reading
--    class_sessions, which a student may not read.

-- 1. the trainer's tick on a topic for one student
CREATE TABLE IF NOT EXISTS student_topic_marks (
	registration_id uuid NOT NULL REFERENCES registrations(id) ON DELETE cascade,
	topic_id uuid NOT NULL REFERENCES course_topics(id) ON DELETE cascade,
	branch_id uuid NOT NULL REFERENCES branches(id),
	batch_id uuid REFERENCES batches(id) ON DELETE set null,
	covered_on date NOT NULL,
	marked_by uuid REFERENCES users(id),
	CONSTRAINT student_topic_marks_pk PRIMARY KEY (registration_id, topic_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS student_topic_marks_topic_idx ON student_topic_marks (topic_id);--> statement-breakpoint
ALTER TABLE student_topic_marks ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE student_topic_marks FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- the branch, and a trainer of another branch teaching the student; a student reads only their own; staff write
CREATE POLICY student_topic_marks_scope ON student_topic_marks FOR ALL
  USING (app_is_super() OR branch_id = app_branch() OR registration_id IN (SELECT app_trainer_students()))
  WITH CHECK (app_is_super() OR branch_id = app_branch() OR registration_id IN (SELECT app_trainer_students()));--> statement-breakpoint
CREATE POLICY student_own ON student_topic_marks AS RESTRICTIVE FOR ALL
  USING (app_role() <> 'student' OR registration_id IN (SELECT id FROM registrations)) WITH CHECK (app_role() <> 'student');--> statement-breakpoint
CREATE POLICY own_only ON student_topic_marks AS RESTRICTIVE FOR SELECT USING (NOT app_own_only() OR registration_id IN (SELECT app_own_students()));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON student_topic_marks TO techcadd_app;--> statement-breakpoint

CREATE OR REPLACE VIEW v_trainer_topics WITH (security_invoker = true) AS
SELECT m.registration_id, bt.topic_id, bt.covered_on, m.batch_id FROM batch_members m JOIN batch_topics bt ON bt.batch_id = m.batch_id
UNION ALL
SELECT s.registration_id, s.topic_id, s.covered_on, s.batch_id FROM student_topic_marks s;--> statement-breakpoint
GRANT SELECT ON v_trainer_topics TO techcadd_app;--> statement-breakpoint

-- 2. the class day on each mark
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS session_date date;--> statement-breakpoint
UPDATE attendance a SET session_date = s.session_date FROM class_sessions s WHERE s.id = a.session_id AND a.session_date IS NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION attendance_session_date() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
  $$ BEGIN
    IF NEW.session_date IS NULL OR TG_OP = 'UPDATE' THEN
      SELECT s.session_date INTO NEW.session_date FROM class_sessions s WHERE s.id = NEW.session_id;
    END IF;
    RETURN NEW;
  END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS attendance_session_date ON attendance;--> statement-breakpoint
CREATE TRIGGER attendance_session_date BEFORE INSERT OR UPDATE OF session_id ON attendance FOR EACH ROW EXECUTE FUNCTION attendance_session_date();--> statement-breakpoint

CREATE OR REPLACE VIEW v_attendance_pct WITH (security_invoker = true) AS
SELECT r.id AS registration_id, r.branch_id,
  (COALESCE(cnt.total, 0) + r.prior_sessions)::int AS sessions_total,
  (COALESCE(cnt.present, 0) + r.prior_present)::int AS sessions_present,
  CASE WHEN COALESCE(cnt.total, 0) + r.prior_sessions = 0 THEN 0
    ELSE ROUND(100.0 * (COALESCE(cnt.present, 0) + r.prior_present) / (COALESCE(cnt.total, 0) + r.prior_sessions))::int END AS pct
FROM registrations r
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE a.present) AS present
  FROM attendance a WHERE a.registration_id = r.id
    AND (a.session_date IS NULL OR a.session_date >= COALESCE(r.joining_date, r.enrollment_date))
) cnt ON true;--> statement-breakpoint

-- certificate eligibility: a topic is covered for the student when the trainer ticked it (for the batch or for them)
-- and the student ticked it too
CREATE OR REPLACE VIEW v_certificate_eligibility WITH (security_invoker = true) AS
SELECT r.id AS registration_id, r.branch_id, r.status AS registration_status,
  b.balance AS fee_balance,
  a.pct AS attendance_pct, a.sessions_total,
  COALESCE(
    (SELECT (s.value #>> '{}')::int FROM settings s WHERE s.key = 'certificate.min_attendance_pct' AND s.branch_id = r.branch_id),
    (SELECT (s.value #>> '{}')::int FROM settings s WHERE s.key = 'certificate.min_attendance_pct' AND s.branch_id IS NULL),
    80) AS min_attendance_pct,
  r.prior_capstone_ok OR EXISTS (SELECT 1 FROM assessments x WHERE x.registration_id = r.id AND x.kind = 'capstone' AND x.approved_at IS NOT NULL) AS capstone_ok,
  e.course_end,
  (e.course_end IS NULL OR e.course_end <= (now() AT TIME ZONE 'Asia/Kolkata')::date) AS course_ended,
  sy.total AS syllabus_total,
  LEAST(sy.covered, sy.total) AS syllabus_covered,
  (sy.total = 0 OR sy.covered >= sy.total) AS syllabus_done
FROM registrations r
JOIN v_fee_balance b ON b.registration_id = r.id
JOIN v_attendance_pct a ON a.registration_id = r.id
LEFT JOIN courses c ON c.id = r.course_id
CROSS JOIN LATERAL (SELECT COALESCE(r.expected_end_date,
  COALESCE(r.joining_date, r.enrollment_date) + 7 * COALESCE(c.duration_weeks, NULLIF(r.custom_course ->> 'durationWeeks', '')::int)) AS course_end) e
CROSS JOIN LATERAL (SELECT
  CASE WHEN r.legacy_reg_no IS NOT NULL THEN 0 ELSE (SELECT count(*)::int FROM course_topics t WHERE t.course_id = r.course_id) END AS total,
  (SELECT count(DISTINCT vt.topic_id)::int FROM v_trainer_topics vt
    JOIN course_topics t ON t.id = vt.topic_id AND t.course_id = r.course_id
    JOIN student_topics st ON st.registration_id = r.id AND st.topic_id = vt.topic_id
    WHERE vt.registration_id = r.id) AS covered) sy;
