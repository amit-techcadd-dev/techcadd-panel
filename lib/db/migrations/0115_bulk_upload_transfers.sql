-- Bulk Upload for transfer requests and website leads: their "Bulk upload" ticks (matches DEFAULT_ROLES in
-- lib/auth/permissions.ts). The branch manager asks for transfers in bulk; website leads stay with head office, which
-- has every tick already.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['transfer:import']) AS x ORDER BY x)
WHERE key = 'branch_manager';
