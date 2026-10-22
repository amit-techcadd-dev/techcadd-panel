-- A certificate can be asked for only when everything is done: fees paid, attendance at the minimum, the capstone
-- project approved, the course's time over and its syllabus complete. The eligibility view adds the last two:
--   course_end    the expected finish date (else joining / registration date + the course's weeks); null = not known
--   course_ended  that day has come (India time); true when it is not known
--   syllabus_*    topics of the course complete for the student: ticked by the trainer of one of their batches AND by
--                 the student (as for course completion). A course without topics in the panel, or a registration
--                 brought in from the old records, has nothing to check.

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
  COALESCE((SELECT max(n) FROM (SELECT count(DISTINCT bt.topic_id)::int AS n FROM batch_members m
    JOIN batch_topics bt ON bt.batch_id = m.batch_id JOIN course_topics t ON t.id = bt.topic_id AND t.course_id = r.course_id
    JOIN student_topics st ON st.registration_id = r.id AND st.topic_id = bt.topic_id
    WHERE m.registration_id = r.id GROUP BY m.batch_id) x), 0) AS covered) sy;
