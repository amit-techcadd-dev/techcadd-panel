-- Permissions split (lib/auth/permissions.ts): every power gets its own tick, and seeing one area no longer shows
-- another's data. Every role keeps the work it did; what it could only see by a leak is not carried over:
--   registration:read  no longer shows fees (registration:money: whoever sees fees), Aadhaar / parents / address
--                      (registration:pii: whoever admits or edits students) or documents (document:*)
--   report:read        no longer shows money (report:money: whoever also sees fees)
-- New ticks, from the tick they rode on (ticks that no longer exist are dropped at the end):
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions
  -- admissions
  || CASE WHEN 'registration:create' = ANY(permissions) OR 'registration:update' = ANY(permissions) THEN ARRAY['registration:pii'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'registration:read' = ANY(permissions) AND 'fee:read' = ANY(permissions) THEN ARRAY['registration:money'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'registration:update' = ANY(permissions) THEN ARRAY['registration:status', 'registration:backdate', 'document:idproof', 'document:create', 'document:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'registration:approve' = ANY(permissions) THEN ARRAY['registration:complete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'registration:read' = ANY(permissions) THEN ARRAY['registration:export', 'document:read', 'announcement:read'] ELSE ARRAY[]::text[] END
  -- leads and calls
  || CASE WHEN 'enquiry:update' = ANY(permissions) THEN ARRAY['enquiry:fee', 'enquiry:followup', 'enquiry:status'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'enquiry:delete' = ANY(permissions) THEN ARRAY['enquiry:restore'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'enquiry:read' = ANY(permissions) THEN ARRAY['enquiry:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'call:update' = ANY(permissions) THEN ARRAY['call:followup'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'call:delete' = ANY(permissions) THEN ARRAY['call:restore'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'call:read' = ANY(permissions) THEN ARRAY['call:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'weblead:assign' = ANY(permissions) THEN ARRAY['weblead:update', 'weblead:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'weblead:read' = ANY(permissions) THEN ARRAY['weblead:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'transfer:read' = ANY(permissions) THEN ARRAY['transfer:export'] ELSE ARRAY[]::text[] END
  -- fees
  || CASE WHEN 'fee:create' = ANY(permissions) THEN ARRAY['fee:backdate'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'fee:create' = ANY(permissions) OR 'fee:update' = ANY(permissions) OR 'fee:approve' = ANY(permissions) THEN ARRAY['fee:discount'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'fee:update' = ANY(permissions) THEN ARRAY['fee:plan'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'registration:update' = ANY(permissions) OR 'registration:create' = ANY(permissions) THEN ARRAY['fee:request'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'fee:approve' = ANY(permissions) THEN ARRAY['fee:refund'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'fee:read' = ANY(permissions) THEN ARRAY['fee:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'receipt:read' = ANY(permissions) THEN ARRAY['receipt:print'] ELSE ARRAY[]::text[] END
  -- academics
  || CASE WHEN 'batch:update' = ANY(permissions) THEN ARRAY['batch:members', 'batch:trainer', 'batch:all'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'assessment:update' = ANY(permissions) THEN ARRAY['assessment:approve'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'assessment:create' = ANY(permissions) THEN ARRAY['assessment:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'certificate:approve' = ANY(permissions) THEN ARRAY['certificate:reject'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'certificate:read' = ANY(permissions) THEN ARRAY['certificate:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'internship:create' = ANY(permissions) THEN ARRAY['internship:update'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'internship:approve' = ANY(permissions) THEN ARRAY['internship:cancel'] ELSE ARRAY[]::text[] END
  -- oversight, help desk, administration
  || CASE WHEN 'report:read' = ANY(permissions) THEN ARRAY['report:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'report:read' = ANY(permissions) AND 'fee:read' = ANY(permissions) THEN ARRAY['report:money'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'audit:read' = ANY(permissions) THEN ARRAY['audit:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'helpdesk:update' = ANY(permissions) THEN ARRAY['helpdesk:assign', 'helpdesk:export', 'announcement:read', 'announcement:create', 'announcement:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'user:update' = ANY(permissions) THEN ARRAY['user:roles', 'user:password', 'user:status', 'user:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'user:read' = ANY(permissions) THEN ARRAY['user:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'branch:update' = ANY(permissions) THEN ARRAY['branch:activate', 'branch:staff'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'setting:update' = ANY(permissions) THEN ARRAY['setting:security', 'setting:letters'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'catalog:read' = ANY(permissions) AND 'catalog:update' = ANY(permissions) THEN ARRAY['catalog:export'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'event:read' = ANY(permissions) THEN ARRAY['event:export'] ELSE ARRAY[]::text[] END
) AS x WHERE x NOT IN ('assessment:update', 'enquiry:approve', 'setting:read') ORDER BY x)
WHERE kind = 'staff';--> statement-breakpoint
-- students: downloading their own receipts (Receipts → Print / download)
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['receipt:print']) AS x ORDER BY x)
WHERE kind = 'student' AND 'receipt:read' = ANY(permissions);
