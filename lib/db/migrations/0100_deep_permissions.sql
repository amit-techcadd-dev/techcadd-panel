-- Deep permissions: what rode on other ticks gets its own (Roles & Permissions). Every role keeps what it could do:
--   attendance:update  change attendance of an earlier day        <- batch:update (academic manager, branch head)
--   teaching:delete    change / delete other trainers' notes, tests <- teaching:approve or batch:update
--   catalog:delete     delete courses and unused categories        <- catalog:update
--   batch:delete       delete batches                              <- batch:update
--   event:delete       delete events nobody signed up for          <- event:update
--   helpdesk:delete    delete tickets and help requests            <- helpdesk:update
--   internship:delete  delete internships with no letter issued    <- internship:approve
--   transfer:delete    delete requests not accepted                <- transfer:create or transfer:approve
--   share:delete       delete class requests not attending         <- share:create, share:approve or share:assign
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions
  || CASE WHEN 'batch:update' = ANY(permissions) THEN ARRAY['attendance:update', 'teaching:delete', 'batch:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'teaching:approve' = ANY(permissions) THEN ARRAY['teaching:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'catalog:update' = ANY(permissions) THEN ARRAY['catalog:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'event:update' = ANY(permissions) THEN ARRAY['event:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'helpdesk:update' = ANY(permissions) THEN ARRAY['helpdesk:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'internship:approve' = ANY(permissions) THEN ARRAY['internship:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'transfer:create' = ANY(permissions) OR 'transfer:approve' = ANY(permissions) THEN ARRAY['transfer:delete'] ELSE ARRAY[]::text[] END
  || CASE WHEN 'share:create' = ANY(permissions) OR 'share:approve' = ANY(permissions) OR 'share:assign' = ANY(permissions) THEN ARRAY['share:delete'] ELSE ARRAY[]::text[] END
) AS x ORDER BY x)
WHERE kind = 'staff';
