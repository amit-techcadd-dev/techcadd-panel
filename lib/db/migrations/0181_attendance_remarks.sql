-- A remark with a check-in / check-out (e.g. "Travelling to Ludhiana for a seminar"), written by the employee when
-- marking from their own login. With a remark they may mark from outside the branch's radius (the place is kept).
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS in_remark text;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS out_remark text;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_out_remark text;--> statement-breakpoint
ALTER TABLE hr_attendance ADD COLUMN IF NOT EXISTS break_in_remark text;
