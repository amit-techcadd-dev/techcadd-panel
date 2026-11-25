-- Settings -> Reset HR data (head office): besides attendance (attendance_from, 0146), a branch can start its leave
-- balances and its weekly reports afresh from a day: leaves before leaves_from are not counted in the balances (nor
-- the "already used" opening counts of that leave year), and weeks before reports_from are not overdue.
ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS leaves_from date;--> statement-breakpoint
ALTER TABLE hr_settings ADD COLUMN IF NOT EXISTS reports_from date;
