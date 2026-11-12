-- New tick registration:course ("Change course": moves a student to another course and changes their fees). It is
-- given to the roles that could already both edit an admission and change total fees (head office, branch managers).
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['registration:course']) AS x ORDER BY x)
WHERE key = 'super_admin' OR ('registration:update' = ANY(permissions) AND 'fee:update' = ANY(permissions));
