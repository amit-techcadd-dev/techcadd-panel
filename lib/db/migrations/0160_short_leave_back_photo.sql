-- Back from a short leave from the employee's own login: "I am back" takes a picture (the camera) as a check-in does,
-- kept with the short leave (Staff Attendance shows it beside the time back). Pictures are saved on the server's own
-- connection, as those of a check-in from the phone are (0155).
ALTER TABLE hr_short_leaves ADD COLUMN IF NOT EXISTS back_photo_id uuid REFERENCES hr_attendance_photos(id);
