-- A course's length as head office states it, in its own unit ("3 months", "45 days", "120 hours", "8 weeks"): the
-- certificate and the verify page print exactly this. duration_weeks stays the length in weeks (worked out from it) for
-- the class schedule on the registration form. Both NULL = not set (the certificate then prints how long the student studied).
ALTER TABLE courses ADD COLUMN IF NOT EXISTS duration_value integer;--> statement-breakpoint
ALTER TABLE courses ADD COLUMN IF NOT EXISTS duration_unit text;--> statement-breakpoint
ALTER TABLE courses ADD CONSTRAINT courses_duration_ck CHECK (
  (duration_value IS NULL AND duration_unit IS NULL)
  OR (duration_value > 0 AND duration_unit IN ('hours', 'days', 'weeks', 'months')));--> statement-breakpoint
-- Duplicate courses merged into one: the duplicate is switched off and points at the course that was kept.
ALTER TABLE courses ADD COLUMN IF NOT EXISTS merged_into uuid REFERENCES courses(id);
