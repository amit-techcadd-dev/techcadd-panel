-- Campus Connect: colleges (with their website, "site") and their people (TPO, HOD, principal, staff…), each with a login
-- to their own portal (role campus_contact, kind 'partner': never the staff panel). They sign up on an open link and head
-- office verifies them, or head office makes the account. They book activities (request -> approval -> confirmation),
-- and a confirmed booking can run as a seminar (events), whose sign-ups and quiz become College Leads.
-- College Leads work as Web Leads do: kept as they arrived, placed in a branch as a Lead (source "College"), seen on both.
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('campus_contact', 'Campus Contact', 'A college''s TPO, staff member or other contact: books activities and sees their own college in the Campus Connect portal.', 'partner', true, '{}', true)
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS colleges (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	name text NOT NULL,
	website text,
	site_host text, -- e.g. abccollege.edu.in (no www.): the "site" shown on College Leads and on Leads
	address text,
	city text,
	state text,
	pincode text,
	university text,
	accreditation text, -- NAAC / NBA
	departments text,
	courses_offered text,
	student_strength integer CHECK (student_strength IS NULL OR student_strength >= 0),
	placement_coordinator text,
	other_contacts text,
	branch_id uuid REFERENCES branches(id), -- the branch that serves it: its college leads go there
	manager_id uuid REFERENCES users(id), -- the relationship manager the college sees
	status text DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'verified', 'blocked')),
	pending_changes jsonb, -- what the college's people changed on the profile, waiting for head office
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS colleges_name_uq ON colleges (lower(name));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS colleges_site_uq ON colleges (site_host) WHERE site_host IS NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS campus_contacts (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	college_id uuid NOT NULL REFERENCES colleges(id),
	user_id uuid NOT NULL UNIQUE REFERENCES users(id),
	type text NOT NULL CHECK (type IN ('tpo', 'staff', 'hod', 'principal', 'coordinator', 'other')),
	other_type text, -- what they wrote for "other"
	name text NOT NULL,
	designation text,
	department text,
	phone text NOT NULL,
	email text NOT NULL,
	status text DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'active', 'rejected', 'blocked')),
	status_reason text,
	self_signup boolean DEFAULT false NOT NULL,
	notices_seen_at timestamp with time zone,
	verified_by uuid REFERENCES users(id),
	verified_at timestamp with time zone,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_contacts_college_idx ON campus_contacts (college_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_contacts_waiting_idx ON campus_contacts (created_at) WHERE status = 'pending';--> statement-breakpoint

-- Training & Technology Catalogue: what a college can ask for.
CREATE TABLE IF NOT EXISTS campus_programmes (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	domain text NOT NULL,
	title text NOT NULL,
	description text,
	outcomes text,
	duration text,
	audience text,
	prerequisites text,
	mode text DEFAULT 'both' NOT NULL CHECK (mode IN ('online', 'offline', 'both')),
	certificate boolean DEFAULT true NOT NULL,
	is_active boolean DEFAULT true NOT NULL,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS campus_programmes_uq ON campus_programmes (lower(domain), lower(title));--> statement-breakpoint
INSERT INTO campus_programmes (domain, title) VALUES
	('Artificial Intelligence', 'Generative AI'), ('Artificial Intelligence', 'Agentic AI'), ('Artificial Intelligence', 'AI Tools'),
	('Data Science', 'Python'), ('Data Science', 'Data Analytics'), ('Data Science', 'Power BI'),
	('Computer Science', 'Full Stack'), ('Computer Science', 'Java'), ('Computer Science', 'Cloud Computing'),
	('Cybersecurity', 'Ethical Hacking'), ('Cybersecurity', 'Network Security'),
	('Mechanical', 'AutoCAD'), ('Mechanical', 'SolidWorks'), ('Mechanical', 'CATIA'),
	('Civil', 'Revit'), ('Civil', 'STAAD Pro'), ('Civil', 'BIM'),
	('Robotics', 'Industrial Robotics'), ('Robotics', 'Automation'),
	('Emerging Technologies', 'AR/VR'), ('Emerging Technologies', 'IoT'), ('Emerging Technologies', '3D Printing')
ON CONFLICT DO NOTHING;--> statement-breakpoint

CREATE SEQUENCE IF NOT EXISTS campus_booking_seq;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS campus_bookings (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	booking_no text NOT NULL UNIQUE,
	college_id uuid NOT NULL REFERENCES colleges(id),
	contact_id uuid REFERENCES campus_contacts(id),
	activity text NOT NULL CHECK (activity IN ('technical_seminar', 'workshop', 'industrial_visit', 'college_event', 'guest_lecture', 'placement_drive', 'career_guidance', 'tech_demo')),
	programme_id uuid REFERENCES campus_programmes(id),
	topic text,
	preferred_date date NOT NULL,
	alternate_date date,
	preferred_time text DEFAULT 'morning' NOT NULL CHECK (preferred_time IN ('morning', 'afternoon', 'full_day')),
	department text,
	target_students text,
	expected_strength integer CHECK (expected_strength IS NULL OR expected_strength >= 0),
	semester text,
	venue text,
	requirements text,
	status text DEFAULT 'submitted' NOT NULL CHECK (status IN ('draft', 'submitted', 'under_review', 'approved', 'confirmed', 'reschedule_requested', 'completed', 'cancelled', 'rejected')),
	confirmed_date date,
	confirmed_time text CHECK (confirmed_time IS NULL OR confirmed_time IN ('morning', 'afternoon', 'full_day')),
	branch_id uuid REFERENCES branches(id),
	assigned_to uuid REFERENCES users(id), -- the trainer / coordinator going
	staff_note text, -- what the college is told (why rejected, what changed)
	reschedule_date date,
	reschedule_reason text,
	students_attended integer CHECK (students_attended IS NULL OR students_attended >= 0),
	event_id uuid REFERENCES events(id), -- the seminar run for it: its QR sign-up, quiz and certificates
	decided_by uuid REFERENCES users(id),
	completed_at timestamp with time zone,
	created_at timestamp with time zone DEFAULT now() NOT NULL,
	updated_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_bookings_college_idx ON campus_bookings (college_id, created_at DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_bookings_status_idx ON campus_bookings (status, preferred_date);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_bookings_confirmed_idx ON campus_bookings (confirmed_date) WHERE confirmed_date IS NOT NULL;--> statement-breakpoint

-- Dates head office closes: holidays, internal meetings, trainers away.
CREATE TABLE IF NOT EXISTS campus_blocked_dates (
	day date PRIMARY KEY,
	reason text NOT NULL,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS campus_drives (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	college_id uuid REFERENCES colleges(id), -- none: open to every college
	company text NOT NULL,
	job_role text NOT NULL,
	qualification text,
	eligible_branches text,
	batch text,
	min_score text,
	ctc text,
	location text,
	selection_process text,
	description text,
	deadline date,
	drive_date date,
	interview_schedule text,
	results text,
	event_id uuid REFERENCES events(id), -- the student registration link
	is_published boolean DEFAULT true NOT NULL,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_drives_list_idx ON campus_drives (is_published, drive_date);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS campus_documents (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	college_id uuid REFERENCES colleges(id), -- none: for every college (a brochure)
	booking_id uuid REFERENCES campus_bookings(id),
	kind text NOT NULL CHECK (kind IN ('certificate', 'photo', 'report', 'attendance', 'placement', 'feedback', 'brochure', 'other')),
	title text NOT NULL,
	file_name text NOT NULL,
	mime text NOT NULL,
	size integer NOT NULL,
	data bytea NOT NULL,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_documents_college_idx ON campus_documents (college_id, created_at DESC);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS campus_feedback (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	booking_id uuid NOT NULL UNIQUE REFERENCES campus_bookings(id),
	college_id uuid NOT NULL REFERENCES colleges(id),
	contact_id uuid REFERENCES campus_contacts(id),
	overall integer NOT NULL CHECK (overall BETWEEN 1 AND 5),
	content integer NOT NULL CHECK (content BETWEEN 1 AND 5),
	speaker integer NOT NULL CHECK (speaker BETWEEN 1 AND 5),
	interactive integer NOT NULL CHECK (interactive BETWEEN 1 AND 5),
	would_repeat boolean NOT NULL,
	suggestions text,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

-- Suggestions and help requests from the portal, answered by head office.
CREATE TABLE IF NOT EXISTS campus_messages (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	college_id uuid NOT NULL REFERENCES colleges(id),
	contact_id uuid REFERENCES campus_contacts(id),
	kind text NOT NULL CHECK (kind IN ('suggestion', 'support')),
	subject text NOT NULL,
	body text NOT NULL,
	reply text,
	replied_by uuid REFERENCES users(id),
	replied_at timestamp with time zone,
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_messages_college_idx ON campus_messages (college_id, created_at DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_messages_open_idx ON campus_messages (created_at) WHERE replied_at IS NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS campus_notices (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	college_id uuid REFERENCES colleges(id), -- none: every college
	title text NOT NULL,
	body text,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS campus_notices_idx ON campus_notices (college_id, created_at DESC);--> statement-breakpoint

-- A seminar can be for a college, and can turn the people who sign up into college leads.
ALTER TABLE events ADD COLUMN IF NOT EXISTS college_id uuid REFERENCES colleges(id);--> statement-breakpoint
ALTER TABLE events ADD COLUMN IF NOT EXISTS college_leads boolean DEFAULT false NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS college_leads (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	college_id uuid REFERENCES colleges(id),
	college_name text,
	site_host text,
	source_url text,
	source text NOT NULL CHECK (source IN ('quiz', 'event', 'signup', 'manual', 'upload')),
	event_id uuid REFERENCES events(id),
	participant_id uuid REFERENCES event_participants(id),
	name text NOT NULL,
	phone text,
	phone_norm text,
	email text,
	course text,
	department text,
	year_of_study text,
	location text,
	message text,
	quiz_score integer,
	quiz_total integer,
	quiz_passed boolean,
	branch_id uuid REFERENCES branches(id), -- none: waiting for head office
	matched_by text CHECK (matched_by IS NULL OR matched_by IN ('college', 'website', 'location', 'event', 'manual')),
	enquiry_id uuid REFERENCES enquiries(id),
	placed_by uuid REFERENCES users(id),
	placed_at timestamp with time zone,
	problem text,
	created_by uuid REFERENCES users(id),
	created_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS college_leads_participant_uq ON college_leads (participant_id) WHERE participant_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS college_leads_branch_idx ON college_leads (branch_id, created_at DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS college_leads_college_idx ON college_leads (college_id, created_at DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS college_leads_site_idx ON college_leads (site_host, created_at DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS college_leads_enquiry_idx ON college_leads (enquiry_id);--> statement-breakpoint

-- Leads shows the college next to the source, as it shows the website of a website lead.
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS college_name text;--> statement-breakpoint
INSERT INTO lookups (kind, value, sort_order) VALUES ('enquiry_source', 'College', 91) ON CONFLICT DO NOTHING;--> statement-breakpoint

-- Who may see what. Campus tables are the institute's, not a branch's (as B2B): whoever holds the tick, and the server's
-- own connection (head office context), which is how the portal reads, always scoped to the signed-in contact's college.
ALTER TABLE colleges ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE colleges FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY colleges_read ON colleges FOR SELECT USING (app_is_super() OR app_has_perm('campus:read') OR app_has_perm('collegelead:read') OR app_has_perm('event:read'));--> statement-breakpoint
CREATE POLICY colleges_insert ON colleges FOR INSERT WITH CHECK (app_is_super() OR app_has_perm('campus:update') OR app_has_perm('collegelead:create'));--> statement-breakpoint
CREATE POLICY colleges_update ON colleges FOR UPDATE USING (app_is_super() OR app_has_perm('campus:update') OR app_has_perm('collegelead:update')) WITH CHECK (app_is_super() OR app_has_perm('campus:update') OR app_has_perm('collegelead:update'));--> statement-breakpoint
ALTER TABLE campus_contacts ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_contacts FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_contacts_staff ON campus_contacts FOR ALL USING (app_is_super() OR app_has_perm('campus:read')) WITH CHECK (app_is_super() OR app_has_perm('campus:staff'));--> statement-breakpoint
ALTER TABLE campus_programmes ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_programmes FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_programmes_staff ON campus_programmes FOR ALL USING (app_is_super() OR app_has_perm('campus:read')) WITH CHECK (app_is_super() OR app_has_perm('campus:create'));--> statement-breakpoint
ALTER TABLE campus_bookings ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_bookings FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_bookings_staff ON campus_bookings FOR ALL USING (app_is_super() OR app_has_perm('campus:read')) WITH CHECK (app_is_super() OR app_has_perm('campus:approve') OR app_has_perm('campus:assign') OR app_has_perm('campus:complete'));--> statement-breakpoint
ALTER TABLE campus_blocked_dates ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_blocked_dates FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_blocked_staff ON campus_blocked_dates FOR ALL USING (app_is_super() OR app_has_perm('campus:read')) WITH CHECK (app_is_super() OR app_has_perm('campus:plan'));--> statement-breakpoint
ALTER TABLE campus_drives ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_drives FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_drives_staff ON campus_drives FOR ALL USING (app_is_super() OR app_has_perm('campus:read')) WITH CHECK (app_is_super() OR app_has_perm('campus:create'));--> statement-breakpoint
ALTER TABLE campus_documents ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_documents FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_documents_staff ON campus_documents FOR ALL USING (app_is_super() OR app_has_perm('campus:read')) WITH CHECK (app_is_super() OR app_has_perm('campus:create'));--> statement-breakpoint
ALTER TABLE campus_feedback ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_feedback FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_feedback_staff ON campus_feedback FOR SELECT USING (app_is_super() OR app_has_perm('campus:read'));--> statement-breakpoint
CREATE POLICY campus_feedback_system ON campus_feedback FOR INSERT WITH CHECK (app_is_super());--> statement-breakpoint
ALTER TABLE campus_messages ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_messages FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_messages_staff ON campus_messages FOR ALL USING (app_is_super() OR app_has_perm('campus:read')) WITH CHECK (app_is_super() OR app_has_perm('campus:update'));--> statement-breakpoint
ALTER TABLE campus_notices ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE campus_notices FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY campus_notices_staff ON campus_notices FOR ALL USING (app_is_super() OR app_has_perm('campus:read')) WITH CHECK (app_is_super() OR app_has_perm('campus:create') OR app_has_perm('campus:approve') OR app_has_perm('campus:complete'));--> statement-breakpoint

-- College leads, as web leads: head office sees all, a branch what was given to it; with the tick they add to their own.
ALTER TABLE college_leads ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE college_leads FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY college_leads_read ON college_leads FOR SELECT USING (app_is_super() OR (branch_id IS NOT NULL AND branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY college_leads_insert ON college_leads FOR INSERT WITH CHECK (app_is_super() OR (app_has_perm('collegelead:create') AND branch_id IS NOT NULL AND branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY college_leads_update ON college_leads FOR UPDATE USING (app_is_super() OR (branch_id IS NOT NULL AND branch_id = app_branch() AND app_has_perm('collegelead:update'))) WITH CHECK (app_is_super() OR (branch_id IS NOT NULL AND branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY college_leads_delete ON college_leads FOR DELETE USING (app_is_super() OR (branch_id IS NOT NULL AND branch_id = app_branch() AND app_has_perm('collegelead:delete')));--> statement-breakpoint
CREATE POLICY student_deny ON college_leads AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE ON colleges, campus_contacts, campus_programmes, campus_bookings, campus_drives, campus_messages TO techcadd_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON campus_blocked_dates TO techcadd_app;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON campus_notices TO techcadd_app;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON campus_documents TO techcadd_app;--> statement-breakpoint
GRANT SELECT, INSERT ON campus_feedback TO techcadd_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON college_leads TO techcadd_app;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE campus_booking_seq TO techcadd_app;--> statement-breakpoint

-- Branch managers handle their branch's college leads, as they run the branch (sending one on, and upload, stay head
-- office's). Head office has every tick already. Campus Connect itself is head office's unless ticked for a role.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['collegelead:read', 'collegelead:create', 'collegelead:update', 'collegelead:delete', 'collegelead:export']) AS x ORDER BY x)
WHERE key = 'branch_manager';--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['campus:read', 'campus:staff', 'campus:approve', 'campus:assign', 'campus:complete', 'campus:update', 'campus:create', 'campus:plan', 'campus:export', 'collegelead:read', 'collegelead:create', 'collegelead:update', 'collegelead:assign', 'collegelead:import', 'collegelead:delete', 'collegelead:export']) AS x ORDER BY x)
WHERE key = 'super_admin';
