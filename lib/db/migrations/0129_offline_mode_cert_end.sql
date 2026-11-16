-- 1. Mode of classes: a registration with none set is Offline (the certificate and the verify page print it).
-- 2. A student whose certificate is issued but whose course end date was never set: the course ended on the issue day
--    (the day the certificate prints as the end of the course), so the certificate list shows it too.
SELECT set_config('app.is_super', 'true', true);
--> statement-breakpoint
UPDATE registrations SET class_mode_id = (SELECT id FROM lookups WHERE kind = 'class_mode' AND lower(value) = 'offline' ORDER BY is_active DESC LIMIT 1)
WHERE class_mode_id IS NULL AND EXISTS (SELECT 1 FROM lookups WHERE kind = 'class_mode' AND lower(value) = 'offline');
--> statement-breakpoint
UPDATE registrations r SET expected_end_date = (ce.issued_at AT TIME ZONE 'Asia/Kolkata')::date
FROM certificates ce
WHERE ce.registration_id = r.id AND NOT ce.is_revoked AND r.expected_end_date IS NULL;
