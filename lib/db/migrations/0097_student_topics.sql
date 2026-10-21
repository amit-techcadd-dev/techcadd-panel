-- Syllabus ticked from both sides: the trainer ticks a topic for the batch (batch_topics), each student ticks it for
-- themselves here. Once both have, it is locked (modules/teaching/service.ts): the trainer cannot untick a topic a
-- student of the batch confirmed, and the student cannot untick one the trainer ticked.
CREATE TABLE IF NOT EXISTS student_topics (
	registration_id uuid NOT NULL REFERENCES registrations(id) ON DELETE cascade,
	topic_id uuid NOT NULL REFERENCES course_topics(id) ON DELETE cascade,
	branch_id uuid NOT NULL REFERENCES branches(id),
	done_at timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT student_topics_registration_id_topic_id_pk PRIMARY KEY (registration_id, topic_id)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS student_topics_topic_idx ON student_topics (topic_id);--> statement-breakpoint
ALTER TABLE student_topics ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE student_topics FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- read: the branch (and a trainer of the batch from another branch); a student: only their own
CREATE POLICY student_topics_scope ON student_topics FOR ALL
  USING (app_is_super() OR branch_id = app_branch() OR registration_id IN (SELECT m.registration_id FROM batch_members m WHERE m.batch_id IN (SELECT app_trainer_batches())))
  WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_own ON student_topics AS RESTRICTIVE FOR ALL
  USING (app_role() <> 'student' OR registration_id IN (SELECT id FROM registrations))
  WITH CHECK (app_role() <> 'student' OR registration_id IN (SELECT id FROM registrations));--> statement-breakpoint
-- only the student ticks or unticks their own; staff only read
CREATE POLICY student_ticks ON student_topics AS RESTRICTIVE FOR INSERT WITH CHECK (app_role() = 'student');--> statement-breakpoint
CREATE POLICY student_unticks ON student_topics AS RESTRICTIVE FOR DELETE USING (app_role() = 'student');--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON student_topics TO techcadd_app;
