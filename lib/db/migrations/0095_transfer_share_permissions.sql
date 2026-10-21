-- Transfers and shared students get their own ticks on Roles & Permissions (transfer:*, share:*), and a Student Requests
-- page: the counselor of the branch a student comes to accepts (approve), then the academic manager puts them in a
-- trainer's batch (assign). Until now these followed registration / batch ticks; every role keeps what it could do:
--   registration:read    -> transfer:read, share:read        (saw Transfers / Shared Students)
--   registration:approve -> transfer:create                  (asked transfers)
--   registration:create  -> transfer:approve, share:approve  (accepted transfers; now shares too)
--   registration:update  -> share:create                     (asked shares)
--   batch:update         -> transfer:assign, share:assign    (put students in batches; accepted shares into one)
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions
  || CASE WHEN 'registration:read' = ANY(permissions) THEN ARRAY['transfer:read', 'share:read'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'registration:approve' = ANY(permissions) THEN ARRAY['transfer:read', 'transfer:create'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'registration:create' = ANY(permissions) THEN ARRAY['transfer:read', 'transfer:approve', 'share:read', 'share:approve'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'registration:update' = ANY(permissions) THEN ARRAY['share:read', 'share:create'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'batch:update' = ANY(permissions) THEN ARRAY['transfer:read', 'transfer:assign', 'share:read', 'share:assign'] ELSE ARRAY[]::text[] END
) AS x ORDER BY x)
WHERE kind = 'staff';
