-- Leads → Take: a telecaller takes a lead nobody holds yet into their My Leads (modules/leads/service.ts takeLead).
-- New tick lead:take, given to telecallers and the RM team (and head office).
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['lead:take']) AS x ORDER BY x)
WHERE key IN ('super_admin', 'telecaller', 'rm_team');
