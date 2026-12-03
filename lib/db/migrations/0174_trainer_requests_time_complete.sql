-- Two requests a trainer sends about a student of their batch:
--   class_time_requests      the student's class time has changed but the registration still has the old one: the
--                            trainer asks for the new time; the counselor (Edit registrations) approves it, and the
--                            registration takes it, or turns it down
--   course_complete_requests the trainer says the course is complete; it is sent only when attendance, the syllabus and
--                            the capstone project are all done, and it tells the academic manager and the counselor
-- Both belong to the student's branch; the trainer who sent one always sees it (they may teach another branch's batch),
-- and whoever runs online batches sees those of online students (helpers of 0167 / 0170, no loop).

CREATE TABLE IF NOT EXISTS class_time_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  registration_id uuid NOT NULL REFERENCES registrations(id),
  batch_id uuid REFERENCES batches(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  class_start_time text NOT NULL CHECK (class_start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  class_minutes integer NOT NULL CHECK (class_minutes BETWEEN 15 AND 720),
  class_days integer CHECK (class_days BETWEEN 1 AND 7),
  note text CHECK (note IS NULL OR length(note) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS class_time_requests_one_open ON class_time_requests (registration_id) WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS class_time_requests_branch_idx ON class_time_requests (branch_id, status);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS course_complete_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  registration_id uuid NOT NULL REFERENCES registrations(id),
  batch_id uuid REFERENCES batches(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  checks jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  done_by uuid REFERENCES users(id),
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS course_complete_requests_one_open ON course_complete_requests (registration_id) WHERE status = 'open';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS course_complete_requests_branch_idx ON course_complete_requests (branch_id, status);--> statement-breakpoint

ALTER TABLE class_time_requests ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE class_time_requests FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY class_time_requests_scope ON class_time_requests FOR ALL
  USING (app_is_super() OR branch_id = app_branch() OR requested_by = app_user() OR (app_batch_online() AND registration_id IN (SELECT app_online_students())))
  WITH CHECK (app_is_super() OR branch_id = app_branch() OR requested_by = app_user() OR (app_batch_online() AND registration_id IN (SELECT app_online_students())));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON class_time_requests TO techcadd_app;--> statement-breakpoint

ALTER TABLE course_complete_requests ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE course_complete_requests FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY course_complete_requests_scope ON course_complete_requests FOR ALL
  USING (app_is_super() OR branch_id = app_branch() OR requested_by = app_user() OR (app_batch_online() AND registration_id IN (SELECT app_online_students())))
  WITH CHECK (app_is_super() OR branch_id = app_branch() OR requested_by = app_user() OR (app_batch_online() AND registration_id IN (SELECT app_online_students())));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON course_complete_requests TO techcadd_app;
--> statement-breakpoint
-- never a student's (their branch would otherwise match)
CREATE POLICY no_students ON class_time_requests AS RESTRICTIVE FOR ALL USING (app_role() <> 'student') WITH CHECK (app_role() <> 'student');--> statement-breakpoint
CREATE POLICY no_students ON course_complete_requests AS RESTRICTIVE FOR ALL USING (app_role() <> 'student') WITH CHECK (app_role() <> 'student');
