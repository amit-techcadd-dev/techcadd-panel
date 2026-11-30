-- Short leave from the employee's own login (My HR / dashboard): "Short leave" saves the time they go out, "I am back"
-- the time they return (both with the phone's location, inside the branch's radius when it is set). Its hours are the
-- time actually away (within what is left this month); the time away comes off the hours worked that day, and any time
-- past the month's short leave is deducted. Saved on the server's own connection (system), as attendance from the
-- phone is. via: where it was taken (the branch tablet or their own login).
ALTER TABLE hr_short_leaves ADD COLUMN IF NOT EXISTS via text DEFAULT 'tablet' NOT NULL;--> statement-breakpoint
ALTER TABLE hr_short_leaves DROP CONSTRAINT IF EXISTS hr_short_leaves_via_check;--> statement-breakpoint
ALTER TABLE hr_short_leaves ADD CONSTRAINT hr_short_leaves_via_check CHECK (via IN ('tablet', 'phone'));--> statement-breakpoint
ALTER TABLE hr_short_leaves ADD COLUMN IF NOT EXISTS out_lat double precision;--> statement-breakpoint
ALTER TABLE hr_short_leaves ADD COLUMN IF NOT EXISTS out_lng double precision;--> statement-breakpoint
ALTER TABLE hr_short_leaves ADD COLUMN IF NOT EXISTS back_lat double precision;--> statement-breakpoint
ALTER TABLE hr_short_leaves ADD COLUMN IF NOT EXISTS back_lng double precision;--> statement-breakpoint
DROP POLICY IF EXISTS hr_short_leaves_system ON hr_short_leaves;--> statement-breakpoint
CREATE POLICY hr_short_leaves_system ON hr_short_leaves FOR ALL USING (app_role() = 'system') WITH CHECK (app_role() = 'system');
