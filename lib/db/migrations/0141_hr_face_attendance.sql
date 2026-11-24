-- Face attendance on a branch tablet, and card taps confirmed from the phone.
-- 1. Tablets (hr_kiosk_devices): a tablet asks to be one (from the kiosk login or HR on it) and keeps a secret; head
--    office approves it for a branch. The kiosk's face check-in and face enrolment work only on an approved tablet.
-- 2. Faces (hr_face_profiles): HR enrols an employee on an approved tablet (3 looks, with the employee's consent). Only
--    the face "numbers" are kept (128 per look) - never a photo; nobody reads them through the app's connection (the
--    server matches on its own connection); whether someone is enrolled is shown through hr_face_status().
-- 3. Card taps (the readers, a card typed at the kiosk) must be confirmed by the employee from their phone within 15
--    minutes (My HR → Today: "I am at the branch", GPS within the branch's radius). Unconfirmed after that, the tap does
--    not count (the day shows "Location not confirmed" for HR / head office to decide). Face check-ins need nothing more.
-- 4. The branch's location (hr_settings: latitude, longitude, radius) for that check.
CREATE TABLE IF NOT EXISTS hr_kiosk_devices (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
	name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 60),
	code text NOT NULL, -- short code shown on the tablet while it waits (e.g. TAB-7F3K)
	token_hash text NOT NULL,
	status text DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'approved', 'revoked')),
	user_agent text,
	requested_by uuid REFERENCES users(id),
	requested_at timestamp with time zone DEFAULT now() NOT NULL,
	approved_by uuid REFERENCES users(id),
	approved_at timestamp with time zone,
	last_seen_at timestamp with time zone
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_kiosk_devices_token_uq ON hr_kiosk_devices (token_hash);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hr_kiosk_devices_branch_idx ON hr_kiosk_devices (branch_id);--> statement-breakpoint
ALTER TABLE hr_kiosk_devices ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_kiosk_devices FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY hr_kiosk_devices_read ON hr_kiosk_devices FOR SELECT
  USING (app_is_super() OR (branch_id = app_branch() AND (app_has_perm('staff:read') OR app_has_perm('staff:assign'))));--> statement-breakpoint
-- approving, renaming, switching off: head office; asking and being seen: the server's own connection
CREATE POLICY hr_kiosk_devices_write ON hr_kiosk_devices FOR ALL USING (app_is_super()) WITH CHECK (app_is_super());--> statement-breakpoint
CREATE POLICY student_deny ON hr_kiosk_devices AS RESTRICTIVE FOR ALL USING (app_role() <> 'student');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_kiosk_devices TO techcadd_app;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS hr_face_profiles (
	user_id uuid PRIMARY KEY REFERENCES hr_employees(user_id) ON DELETE CASCADE,
	branch_id uuid NOT NULL REFERENCES branches(id),
	descriptors jsonb NOT NULL CHECK (jsonb_typeof(descriptors) = 'array' AND jsonb_array_length(descriptors) BETWEEN 1 AND 6),
	consent_at timestamp with time zone NOT NULL,
	enrolled_by uuid REFERENCES users(id),
	device_id uuid REFERENCES hr_kiosk_devices(id) ON DELETE SET NULL,
	enrolled_at timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE hr_face_profiles ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE hr_face_profiles FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- face numbers: the server's own connection only (enrolling and matching run there after the app's own checks)
CREATE POLICY hr_face_profiles_system ON hr_face_profiles FOR ALL USING (app_role() = 'system') WITH CHECK (app_role() = 'system');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON hr_face_profiles TO techcadd_app;--> statement-breakpoint

-- who of a branch has a face enrolled (and when), without the face numbers: the branch's staff and the person
CREATE OR REPLACE FUNCTION hr_face_status(b uuid) RETURNS TABLE (user_id uuid, enrolled_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT f.user_id, f.enrolled_at FROM hr_face_profiles f
  WHERE f.branch_id = b AND app_role() <> 'student' AND (app_is_super() OR app_branch() = b)
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION hr_face_status(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION hr_face_status(uuid) TO techcadd_app;--> statement-breakpoint

-- card taps waiting for the phone's confirmation; how a face check-in matched
-- a check-in / check-out by face on the tablet
ALTER TABLE hr_attendance DROP CONSTRAINT IF EXISTS hr_attendance_in_source_check;--> statement-breakpoint
ALTER TABLE hr_attendance ADD CONSTRAINT hr_attendance_in_source_check CHECK (in_source IN ('reader', 'kiosk', 'manual', 'edit', 'face'));--> statement-breakpoint
ALTER TABLE hr_attendance DROP CONSTRAINT IF EXISTS hr_attendance_out_source_check;--> statement-breakpoint
ALTER TABLE hr_attendance ADD CONSTRAINT hr_attendance_out_source_check CHECK (out_source IN ('reader', 'kiosk', 'manual', 'edit', 'face'));--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS in_confirm_by timestamp with time zone;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS in_confirmed_at timestamp with time zone;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS out_confirm_by timestamp with time zone;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS out_confirmed_at timestamp with time zone;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS in_face_distance real;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS out_face_distance real;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS in_device_id uuid REFERENCES hr_kiosk_devices(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS out_device_id uuid REFERENCES hr_kiosk_devices(id) ON DELETE SET NULL;--> statement-breakpoint

ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS geo_lat double precision CHECK (geo_lat IS NULL OR geo_lat BETWEEN -90 AND 90);--> statement-breakpoint
ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS geo_lng double precision CHECK (geo_lng IS NULL OR geo_lng BETWEEN -180 AND 180);--> statement-breakpoint
ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS geo_radius_m integer DEFAULT 150 NOT NULL CHECK (geo_radius_m BETWEEN 30 AND 2000);
