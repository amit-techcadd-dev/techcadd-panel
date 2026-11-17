-- "Edit student details" (registration:details): correct a student's name, date of birth, gender, mobile, e-mail and -
-- with "See personal details" - parents' names, address and other numbers (Registrations → Edit details). Given to every
-- role that could already edit an admission, so every role keeps what it could do. No table change: certificates read
-- the name from the student's record, so an issued certificate shows the corrected name (same number, link and QR).
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['registration:details']) AS x ORDER BY x)
WHERE key = 'super_admin' OR 'registration:update' = ANY(permissions);
