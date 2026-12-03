-- Attendance and the syllabus ticks are the batch's trainer's (or the stand-in of that day). The academic managers see
-- them in Class Management but no longer mark them. New tick "Mark in other trainers' batches" (attendance:all) lets
-- someone mark a batch they do not teach: head office only.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['attendance:all']) AS x ORDER BY x)
WHERE key = 'super_admin' AND NOT ('attendance:all' = ANY(permissions));
