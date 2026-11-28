-- Attendance from the employee's own phone (My HR -> Mark attendance): their face, saved first at the branch tablet,
-- is matched live (blink), and the picture and the location are kept. The tablet keeps the location only.
ALTER TABLE hr_attendance DROP CONSTRAINT IF EXISTS hr_attendance_in_source_check;--> statement-breakpoint
ALTER TABLE hr_attendance ADD CONSTRAINT hr_attendance_in_source_check CHECK (in_source IN ('reader', 'kiosk', 'manual', 'edit', 'face', 'phone'));--> statement-breakpoint
ALTER TABLE hr_attendance DROP CONSTRAINT IF EXISTS hr_attendance_out_source_check;--> statement-breakpoint
ALTER TABLE hr_attendance ADD CONSTRAINT hr_attendance_out_source_check CHECK (out_source IN ('reader', 'kiosk', 'manual', 'edit', 'face', 'phone'));
