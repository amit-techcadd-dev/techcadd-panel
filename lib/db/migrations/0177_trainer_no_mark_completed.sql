-- A trainer does not mark a course completed by hand: they send "Course complete" from My Classes (attendance, syllabus
-- and project are checked first) and the academic manager or the counselor completes it. The managers keep the override.
UPDATE roles SET permissions = ARRAY(SELECT p FROM unnest(permissions) AS p WHERE p <> 'registration:complete' ORDER BY p)
WHERE key = 'trainer';
