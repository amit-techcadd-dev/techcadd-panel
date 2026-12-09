-- A shift with free time in it (e.g. 9 AM - 8 PM with 4 - 6 PM free: works 9-4 and 6-8). The employee checks out for
-- the free time and checks in again after it; the free time is not counted as worked, and leaving for it early or
-- coming back late counts like late / early.
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS break_start text;--> statement-breakpoint
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS break_end text;--> statement-breakpoint
ALTER TABLE hr_shift_days ADD COLUMN IF NOT EXISTS break_start text;--> statement-breakpoint
ALTER TABLE hr_shift_days ADD COLUMN IF NOT EXISTS break_end text;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_out text;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_in text;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_out_source text;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_in_source text;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_out_lat double precision;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_out_lng double precision;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_in_lat double precision;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_in_lng double precision;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_out_photo_id uuid REFERENCES hr_attendance_photos(id);--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_in_photo_id uuid REFERENCES hr_attendance_photos(id);
