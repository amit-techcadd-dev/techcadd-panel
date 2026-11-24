-- Class attendance: Leave, holidays and a stand-in trainer.
--   attendance.on_leave   a student on leave that day (L): not present, and the day is not held against them
--   class_holidays        a day with no class, with a remark (Diwali, a strike, the lab being repaired...): for one batch,
--                         every batch of a branch, or every branch. It is not a class day: it does not count in anyone's
--                         attendance, and no attendance is marked on it. Set by whoever has "Attendance → Holidays".
--   class_sessions.stand_in_id / stand_in_note   the batch's trainer is away that day: another trainer takes the class
--                         and marks that day's attendance and topics. Set by whoever has "Attendance → Stand-in trainer".
-- app_course_attendance (0130r) now leaves out holidays and the days a student was on leave.

ALTER TABLE attendance ADD COLUMN on_leave boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE attendance ADD CONSTRAINT attendance_leave_not_present CHECK (NOT (on_leave AND present));--> statement-breakpoint

ALTER TABLE class_sessions ADD COLUMN stand_in_id uuid REFERENCES users(id);--> statement-breakpoint
ALTER TABLE class_sessions ADD COLUMN stand_in_note text;--> statement-breakpoint
ALTER TABLE class_sessions ADD COLUMN stand_in_by uuid REFERENCES users(id);--> statement-breakpoint
CREATE INDEX class_sessions_stand_in_idx ON class_sessions (stand_in_id, session_date) WHERE stand_in_id IS NOT NULL;--> statement-breakpoint

CREATE TABLE class_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid REFERENCES branches(id), -- null: every branch
  batch_id uuid REFERENCES batches(id), -- null: every batch of the branch (or of every branch)
  day date NOT NULL,
  remark text NOT NULL CHECK (length(trim(remark)) BETWEEN 2 AND 300),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (batch_id IS NULL OR branch_id IS NOT NULL)
);--> statement-breakpoint
CREATE UNIQUE INDEX class_holidays_uq ON class_holidays (coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid), day);--> statement-breakpoint
CREATE INDEX class_holidays_day_idx ON class_holidays (day);--> statement-breakpoint
ALTER TABLE class_holidays ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE class_holidays FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY class_holidays_read ON class_holidays FOR SELECT USING (branch_id IS NULL OR app_is_super() OR branch_id = app_branch() OR batch_id IN (SELECT app_trainer_batches()));--> statement-breakpoint
CREATE POLICY class_holidays_write ON class_holidays FOR ALL USING (app_is_super() OR branch_id = app_branch()) WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_deny ON class_holidays AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON class_holidays TO techcadd_app;--> statement-breakpoint

-- The holiday of a batch on a day (its remark), else null: the batch's own, its branch's, or every branch's.
CREATE OR REPLACE FUNCTION app_class_holiday(p_batch uuid, p_day date) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS $$
  SELECT h.remark FROM class_holidays h JOIN batches b ON b.id = p_batch
  WHERE h.day = p_day AND (h.batch_id = b.id OR (h.batch_id IS NULL AND (h.branch_id IS NULL OR h.branch_id = b.branch_id)))
  ORDER BY h.batch_id NULLS LAST, h.branch_id NULLS LAST LIMIT 1
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_class_holiday(uuid, date) TO techcadd_app;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_course_attendance(p_ids uuid[], p_today date)
  RETURNS TABLE (registration_id uuid, start_on date, stop_on date, class_days int, present_days int, marked_days int, prior_sessions int, prior_present int)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS $$
  WITH g AS (
    SELECT r.id, coalesce(r.joining_date, r.enrollment_date) AS start,
      least(p_today, coalesce(r.expected_end_date, p_today)) AS stop, r.prior_sessions, r.prior_present
    FROM registrations r WHERE r.id = ANY (p_ids)
  ),
  -- every mark of theirs in the time, except on a holiday of that class's batch
  marks AS (
    SELECT g.id AS reg, s.session_date AS day, a.present, a.on_leave
    FROM g JOIN attendance a ON a.registration_id = g.id JOIN class_sessions s ON s.id = a.session_id
    WHERE s.session_date BETWEEN g.start AND g.stop
      AND NOT EXISTS (SELECT 1 FROM class_holidays h WHERE h.day = s.session_date
        AND (h.batch_id = s.batch_id OR (h.batch_id IS NULL AND (h.branch_id IS NULL OR h.branch_id = s.branch_id))))
  ),
  -- class days: a batch of theirs meets (its weekdays) or held a class, not a holiday of that batch; and any day marked
  days AS (
    SELECT g.id AS reg, x.day FROM g CROSS JOIN LATERAL (
      SELECT d::date AS day, b.id AS batch_id, b.branch_id FROM batch_members m JOIN batches b ON b.id = m.batch_id
        CROSS JOIN generate_series(greatest(g.start, coalesce(b.start_date, g.start)), g.stop, interval '1 day') d
        WHERE m.registration_id = g.id AND b.days IS NOT NULL AND extract(isodow FROM d)::int = ANY (b.days)
      UNION
      SELECT s.session_date, s.batch_id, s.branch_id FROM batch_members m JOIN class_sessions s ON s.batch_id = m.batch_id
        WHERE m.registration_id = g.id AND s.session_date BETWEEN g.start AND g.stop
    ) x
    WHERE NOT EXISTS (SELECT 1 FROM class_holidays h WHERE h.day = x.day
      AND (h.batch_id = x.batch_id OR (h.batch_id IS NULL AND (h.branch_id IS NULL OR h.branch_id = x.branch_id))))
    UNION SELECT reg, day FROM marks WHERE NOT on_leave
  ),
  -- on leave that day (and not marked present / absent in another batch the same day): not a class day for them
  off AS (SELECT reg, day FROM marks WHERE on_leave EXCEPT SELECT reg, day FROM marks WHERE NOT on_leave)
  SELECT g.id, g.start, g.stop,
    (SELECT count(*)::int FROM (SELECT day FROM days WHERE reg = g.id EXCEPT SELECT day FROM off WHERE reg = g.id) z),
    (SELECT count(DISTINCT day)::int FROM marks WHERE reg = g.id AND present),
    (SELECT count(DISTINCT day)::int FROM marks WHERE reg = g.id AND NOT on_leave),
    g.prior_sessions, g.prior_present
  FROM g
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_course_attendance(uuid[], date) TO techcadd_app;--> statement-breakpoint

-- the marked-classes % (0130o) leaves out leave days and holidays too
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
    AND NOT EXISTS (SELECT 1 FROM class_sessions s JOIN class_holidays h ON h.day = s.session_date
      AND (h.batch_id = s.batch_id OR (h.batch_id IS NULL AND (h.branch_id IS NULL OR h.branch_id = s.branch_id))) WHERE s.id = a.session_id)
) cnt ON true;--> statement-breakpoint

-- the two new ticks: head office by default (Roles & permissions can give them to anyone)
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['attendance:holiday', 'attendance:standin']) AS x ORDER BY x)
WHERE key = 'super_admin';
