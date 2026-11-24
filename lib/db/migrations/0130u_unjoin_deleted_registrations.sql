-- An enquiry is "Joined" only while a registration made from it stands. Deleting a registration left its enquiry
-- Joined (e.g. ENQ-MOH-26-0041: registration deleted, the student shown as joined but not registered). From now on
-- deleting a registration takes its enquiry back (modules/ops/recycle.ts unjoinEnquiry); this puts right the ones
-- already left behind: Joined, with registrations that are all deleted -> the status before it was joined (New,
-- Contacted or Demo; otherwise Contacted), with a note in its history. Enquiries without any registration row (old
-- imports) are not touched.
WITH fix AS (
  SELECT e.id, e.branch_id,
    coalesce((SELECT CASE WHEN ev.from_status::text IN ('new', 'contacted', 'demo') THEN ev.from_status::text END
              FROM enquiry_events ev WHERE ev.enquiry_id = e.id AND ev.to_status = 'joined' ORDER BY ev.at DESC LIMIT 1), 'contacted') AS back
  FROM enquiries e
  WHERE e.status = 'joined' AND e.deleted_at IS NULL
    AND EXISTS (SELECT 1 FROM registrations r WHERE r.enquiry_id = e.id)
    AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.enquiry_id = e.id AND r.deleted_at IS NULL)
), events AS (
  INSERT INTO enquiry_events (enquiry_id, branch_id, by_user, from_status, to_status, note)
  SELECT id, branch_id, NULL, 'joined', back::enquiry_status, 'Its registration was deleted: no longer joined (put right automatically)' FROM fix
  RETURNING 1
)
UPDATE enquiries e SET status = fix.back::enquiry_status, next_follow_up = NULL, updated_at = now() FROM fix WHERE e.id = fix.id;
