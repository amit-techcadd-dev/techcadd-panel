-- Files of a test (question paper, answer key, anything else), as many as needed. The trainer adds them; the students of
-- the test's batch see and download them with the test (and their marks) in their portal.
CREATE TABLE IF NOT EXISTS test_files (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	test_id uuid NOT NULL REFERENCES tests(id) ON DELETE cascade,
	branch_id uuid NOT NULL REFERENCES branches(id),
	file_name text NOT NULL,
	mime text NOT NULL,
	size_bytes integer NOT NULL,
	data bytea NOT NULL,
	uploaded_by uuid REFERENCES users(id),
	uploaded_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS test_files_test_idx ON test_files (test_id, uploaded_at);--> statement-breakpoint
ALTER TABLE test_files ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE test_files FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- the test's rules decide: staff of the branch (and its trainer from another branch); a student, the tests of their batches
CREATE POLICY test_files_scope ON test_files FOR ALL USING (test_id IN (SELECT id FROM tests)) WITH CHECK (test_id IN (SELECT id FROM tests));--> statement-breakpoint
CREATE POLICY student_read_only ON test_files AS RESTRICTIVE FOR ALL USING (true) WITH CHECK (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON test_files TO techcadd_app;
