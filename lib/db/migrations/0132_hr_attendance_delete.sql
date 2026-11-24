-- Head office may delete one day's attendance record of an employee (Staff Attendance → Edit times → Delete record).
-- Only a head-office login holding "Edit in / out times"; the record is written to the audit log before it goes.
CREATE POLICY hr_attendance_delete ON hr_attendance FOR DELETE USING (app_is_super() AND app_role() <> 'system' AND app_has_perm('staff:times'));--> statement-breakpoint
GRANT DELETE ON hr_attendance TO techcadd_app;
