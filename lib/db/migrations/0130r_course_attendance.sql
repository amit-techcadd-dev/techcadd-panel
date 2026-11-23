-- A student's attendance over the whole course (modules/academics/course-attendance.ts): from the joining date to the
-- course end (or today), every day a batch of theirs meets (its weekdays, not before it started), any day a class of
-- their batch was held and any day they were marked, each day once; present = days marked present (a class day not
-- marked counts as not present). Reads class days as head office: a student cannot read class_sessions, and a trainer
-- sees only their own batches. Callers pass only registrations they can see: the app calls it as
--   app_course_attendance(array(select id from registrations where id = any($ids)), $today)
-- so the inner select keeps the caller's own rules.
CREATE OR REPLACE FUNCTION app_course_attendance(p_ids uuid[], p_today date)
  RETURNS TABLE (registration_id uuid, start_on date, stop_on date, class_days int, present_days int, marked_days int, prior_sessions int, prior_present int)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS $$
  WITH g AS (
    SELECT r.id, coalesce(r.joining_date, r.enrollment_date) AS start,
      least(p_today, coalesce(r.expected_end_date, p_today)) AS stop, r.prior_sessions, r.prior_present
    FROM registrations r WHERE r.id = ANY (p_ids)
  )
  SELECT g.id, g.start, g.stop,
    (SELECT count(*)::int FROM (
        SELECT d::date AS day FROM batch_members m JOIN batches b ON b.id = m.batch_id
          CROSS JOIN generate_series(greatest(g.start, coalesce(b.start_date, g.start)), g.stop, interval '1 day') d
          WHERE m.registration_id = g.id AND b.days IS NOT NULL AND extract(isodow FROM d)::int = ANY (b.days)
        UNION
        SELECT s.session_date FROM batch_members m JOIN class_sessions s ON s.batch_id = m.batch_id
          WHERE m.registration_id = g.id AND s.session_date BETWEEN g.start AND g.stop
        UNION
        SELECT s.session_date FROM attendance a JOIN class_sessions s ON s.id = a.session_id
          WHERE a.registration_id = g.id AND s.session_date BETWEEN g.start AND g.stop
      ) x),
    (SELECT (count(DISTINCT s.session_date) FILTER (WHERE a.present))::int FROM attendance a JOIN class_sessions s ON s.id = a.session_id
      WHERE a.registration_id = g.id AND s.session_date BETWEEN g.start AND g.stop),
    (SELECT count(DISTINCT s.session_date)::int FROM attendance a JOIN class_sessions s ON s.id = a.session_id
      WHERE a.registration_id = g.id AND s.session_date BETWEEN g.start AND g.stop),
    g.prior_sessions, g.prior_present
  FROM g
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_course_attendance(uuid[], date) TO techcadd_app;
