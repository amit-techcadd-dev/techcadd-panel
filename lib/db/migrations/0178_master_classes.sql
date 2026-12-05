-- Master classes: a special class (title, instructor, date and time, online link or venue) for the students a filter
-- picks: by branch, by course (technology) and by trainer, each one, several or all. The students it picks see it in
-- their portal and press "I'm interested" to book a seat; the panel sends them the invitation on WhatsApp (AiSensy).
--   branch_id: the branch that made it (null = head office, any branches). A branch makes them for its own students.
--   branch_ids / course_ids / trainer_ids: empty = every one. statuses: the students' registration statuses.
CREATE TABLE master_classes (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	branch_id uuid REFERENCES branches(id),
	title text NOT NULL,
	instructor text NOT NULL,
	about text,
	starts_at timestamptz NOT NULL,
	duration_min integer NOT NULL DEFAULT 60,
	mode text NOT NULL DEFAULT 'online',
	venue text,
	link text,
	seats integer,
	branch_ids uuid[] NOT NULL DEFAULT '{}',
	course_ids uuid[] NOT NULL DEFAULT '{}',
	trainer_ids uuid[] NOT NULL DEFAULT '{}',
	statuses text[] NOT NULL DEFAULT '{active,on_hold}',
	is_open boolean NOT NULL DEFAULT true,
	sent_at timestamptz,
	sent_count integer NOT NULL DEFAULT 0,
	created_by uuid REFERENCES users(id),
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now(),
	deleted_at timestamptz,
	deleted_by uuid REFERENCES users(id),
	CONSTRAINT master_classes_mode_ck CHECK (mode IN ('online', 'offline', 'hybrid')),
	CONSTRAINT master_classes_duration_ck CHECK (duration_min BETWEEN 5 AND 1440),
	CONSTRAINT master_classes_seats_ck CHECK (seats IS NULL OR seats > 0)
);--> statement-breakpoint
CREATE INDEX master_classes_starts_idx ON master_classes (starts_at);--> statement-breakpoint
CREATE INDEX master_classes_branch_idx ON master_classes (branch_id, starts_at);--> statement-breakpoint
-- the students who pressed "I'm interested" (one seat each); branch_id = the student's branch
CREATE TABLE master_class_seats (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	master_class_id uuid NOT NULL REFERENCES master_classes(id) ON DELETE CASCADE,
	branch_id uuid NOT NULL REFERENCES branches(id),
	person_id uuid NOT NULL REFERENCES persons(id),
	registration_id uuid NOT NULL REFERENCES registrations(id),
	created_at timestamptz NOT NULL DEFAULT now(),
	CONSTRAINT master_class_seats_uq UNIQUE (master_class_id, person_id)
);--> statement-breakpoint
CREATE INDEX master_class_seats_branch_idx ON master_class_seats (branch_id);--> statement-breakpoint
CREATE INDEX master_class_seats_person_idx ON master_class_seats (person_id);--> statement-breakpoint
ALTER TABLE master_classes ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE master_classes FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE master_class_seats ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE master_class_seats FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- read: head office's (every branch can be in them) and the branch's own; write: head office, or the branch its own
CREATE POLICY master_classes_read ON master_classes FOR SELECT USING (app_is_super() OR branch_id IS NULL OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY master_classes_write ON master_classes FOR ALL USING (app_is_super() OR branch_id = app_branch()) WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY not_deleted ON master_classes AS RESTRICTIVE FOR SELECT USING (deleted_at IS NULL OR coalesce(current_setting('app.show_deleted', true), '') = 'on');--> statement-breakpoint
CREATE POLICY student_no_insert ON master_classes AS RESTRICTIVE FOR INSERT WITH CHECK (app_role() <> 'student');--> statement-breakpoint
CREATE POLICY student_no_update ON master_classes AS RESTRICTIVE FOR UPDATE USING (app_role() <> 'student');--> statement-breakpoint
CREATE POLICY student_no_delete ON master_classes AS RESTRICTIVE FOR DELETE USING (app_role() <> 'student');--> statement-breakpoint
-- seats: the student's branch (all for head office); a student only their own
CREATE POLICY master_class_seats_scope ON master_class_seats FOR ALL USING (app_is_super() OR branch_id = app_branch()) WITH CHECK (app_is_super() OR branch_id = app_branch());--> statement-breakpoint
CREATE POLICY student_own ON master_class_seats AS RESTRICTIVE FOR ALL USING (app_role() <> 'student' OR person_id = app_person()) WITH CHECK (app_role() <> 'student' OR (person_id = app_person() AND registration_id IN (SELECT id FROM registrations)));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON master_classes, master_class_seats TO techcadd_app;--> statement-breakpoint
-- the ticks: head office, branch managers and academic managers run master classes; trainers and the Online AM see them
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['masterclass:read', 'masterclass:create', 'masterclass:update', 'masterclass:delete', 'masterclass:whatsapp']) AS x ORDER BY x)
WHERE key IN ('super_admin', 'branch_manager', 'academic_manager');--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['masterclass:read']) AS x ORDER BY x)
WHERE key IN ('trainer', 'virtual_academic_manager');
