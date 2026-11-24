-- A branch tablet asks from a public link (/tablet: its name and its branch, no login needed); head office accepts it
-- in Employees → Tablets, and a login of its own is made for it (the Attendance Kiosk role, that branch), shown to head
-- office once. That login signs in only on that tablet (the tablet's key, kept in its browser, must match), and the
-- tablet then shows only Attendance and Face save. Switching the tablet off switches its login off.
ALTER TABLE hr_kiosk_devices ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE hr_kiosk_devices ADD COLUMN IF NOT EXISTS requested_ip text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS hr_kiosk_devices_user_uq ON hr_kiosk_devices (user_id) WHERE user_id IS NOT NULL;
