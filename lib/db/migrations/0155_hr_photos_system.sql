-- Attendance from the employee's own login (My HR / dashboard) keeps a picture, saved on the server's own connection
-- (system). The pictures table let only the tablet login (kiosk:create) add one, so the save was refused ("You do
-- not have access to this"). The server's own connection may now add pictures, as it may attendance rows.
DROP POLICY IF EXISTS hr_attendance_photos_system ON hr_attendance_photos;--> statement-breakpoint
CREATE POLICY hr_attendance_photos_system ON hr_attendance_photos FOR ALL USING (app_role() = 'system') WITH CHECK (app_role() = 'system');
