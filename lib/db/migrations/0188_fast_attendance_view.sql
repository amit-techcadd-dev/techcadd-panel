-- v_attendance_pct and v_certificate_eligibility, the same numbers with far less work (Students, Certificate Requests
-- and the dashboard waited 3-8 s for them):
--  * the marks made on a holiday were looked for student by student, reading every class of the database each time
--    (students x classes). Which classes fell on a holiday does not depend on the student: worked out once per query.
--  * topics covered are counted only when the course has a syllabus (none: 0 of 0, as before).
-- (eligibility, which reads the other, first: the order in which people's queries lock them)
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
  LEAST(sc.covered, sy.total) AS syllabus_covered,
  (sy.total = 0 OR sc.covered >= sy.total) AS syllabus_done
FROM registrations r
JOIN v_fee_balance b ON b.registration_id = r.id
JOIN v_attendance_pct a ON a.registration_id = r.id
LEFT JOIN courses c ON c.id = r.course_id
CROSS JOIN LATERAL (SELECT COALESCE(r.expected_end_date,
  COALESCE(r.joining_date, r.enrollment_date) + 7 * COALESCE(c.duration_weeks, NULLIF(r.custom_course ->> 'durationWeeks', '')::int)) AS course_end) e
CROSS JOIN LATERAL (SELECT
  CASE WHEN r.legacy_reg_no IS NOT NULL THEN 0 ELSE (SELECT count(*)::int FROM course_topics t WHERE t.course_id = r.course_id) END AS total) sy
CROSS JOIN LATERAL (SELECT
  CASE WHEN sy.total = 0 THEN 0 ELSE (SELECT count(DISTINCT vt.topic_id)::int FROM v_trainer_topics vt
    JOIN course_topics t ON t.id = vt.topic_id AND t.course_id = r.course_id
    JOIN student_topics st ON st.registration_id = r.id AND st.topic_id = vt.topic_id
    WHERE vt.registration_id = r.id) END AS covered) sc;--> statement-breakpoint

CREATE OR REPLACE VIEW v_attendance_pct WITH (security_invoker = true) AS
SELECT r.id AS registration_id, r.branch_id,
  (COALESCE(cnt.total, 0) + r.prior_sessions)::int AS sessions_total,
  (COALESCE(cnt.present, 0) + r.prior_present)::int AS sessions_present,
  CASE WHEN COALESCE(cnt.total, 0) + r.prior_sessions = 0 THEN 0
    ELSE ROUND(100.0 * (COALESCE(cnt.present, 0) + r.prior_present) / (COALESCE(cnt.total, 0) + r.prior_sessions))::int END AS pct
FROM registrations r
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE a.present) AS present
  FROM attendance a WHERE a.registration_id = r.id AND NOT a.on_leave
    AND (a.session_date IS NULL OR a.session_date >= COALESCE(r.joining_date, r.enrollment_date))
    -- both sides are never null (class_sessions.id is the key, attendance.session_id part of one), so NOT IN is NOT EXISTS
    AND a.session_id NOT IN (SELECT s.id FROM class_holidays h JOIN class_sessions s ON s.session_date = h.day
      AND (h.batch_id = s.batch_id OR (h.batch_id IS NULL AND (h.branch_id IS NULL OR h.branch_id = s.branch_id))))
) cnt ON true;
