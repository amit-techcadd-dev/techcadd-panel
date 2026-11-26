-- Head office completing a certificate (Certificate desk -> Complete & issue, or bulk issue) marks every syllabus topic
-- done for the student: the trainer's tick (student_topic_marks) and the student's own (student_topics). The student's
-- side was insert-only for the student; head office (super admin) may now add it too. Untick stays the student's.
DROP POLICY IF EXISTS student_ticks ON student_topics;--> statement-breakpoint
CREATE POLICY student_ticks ON student_topics AS RESTRICTIVE FOR INSERT WITH CHECK (app_role() = 'student' OR app_is_super());
