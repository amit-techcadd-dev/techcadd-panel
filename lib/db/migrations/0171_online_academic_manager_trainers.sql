-- "Virtual Academic Manager" is now called "Online Academic Manager" (same role key, same ticks).
-- Two new ticks for the Trainers page and the students cards on the dashboard:
--   batch:details        "Trainers overview": every role that works on every batch (batch:all) gets it
--   classrating:details  "Ratings on the Trainers page": both academic managers (and whoever sees class ratings)
-- The Online Academic Manager works from no branch of their own, so the class ratings of online students (any branch)
-- are readable to whoever runs online batches, as their attendance already is (0167).
UPDATE roles SET name = 'Online Academic Manager', updated_at = now(),
  description = replace(description, 'Virtual Academic Manager', 'Online Academic Manager')
WHERE key = 'virtual_academic_manager' AND name = 'Virtual Academic Manager';--> statement-breakpoint

UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['batch:details']) AS x ORDER BY x)
WHERE 'batch:all' = ANY(permissions) AND NOT ('batch:details' = ANY(permissions));--> statement-breakpoint

UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['classrating:details']) AS x ORDER BY x)
WHERE (key IN ('super_admin', 'academic_manager', 'virtual_academic_manager') OR 'classrating:read' = ANY(permissions))
  AND NOT ('classrating:details' = ANY(permissions));--> statement-breakpoint

DROP POLICY IF EXISTS class_ratings_online ON class_ratings;--> statement-breakpoint
CREATE POLICY class_ratings_online ON class_ratings FOR SELECT
  USING (app_batch_online() AND registration_id IN (SELECT app_online_students()));
