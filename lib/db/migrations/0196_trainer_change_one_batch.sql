-- Change trainer: a student moved to another batch is taken out of every other batch (one student, one batch).
-- Moves made before this fix could leave the student in the old batch too, when the manager's reach did not show that
-- batch (another branch, an offline batch for the Online Academic Manager). Their latest move is kept: they leave every
-- other batch. Their attendance, syllabus ticks, notes and tests stay (batch_member_history, 0195).
SELECT set_config('app.role','system',true), set_config('app.is_super','true',true);--> statement-breakpoint
WITH last_move AS (
  SELECT DISTINCT ON (q.registration_id) q.registration_id, q.to_batch_id
  FROM trainer_change_requests q
  WHERE q.status = 'moved' AND q.to_batch_id IS NOT NULL
  ORDER BY q.registration_id, q.decided_at DESC NULLS LAST
)
DELETE FROM batch_members m
USING last_move l
WHERE m.registration_id = l.registration_id
  AND m.batch_id <> l.to_batch_id
  AND EXISTS (SELECT 1 FROM batch_members n WHERE n.registration_id = l.registration_id AND n.batch_id = l.to_batch_id);
