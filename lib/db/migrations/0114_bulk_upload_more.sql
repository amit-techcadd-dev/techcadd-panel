-- Bulk Upload for courses and course categories, staff, batches and attendance: their "Bulk upload" ticks (matches
-- DEFAULT_ROLES in lib/auth/permissions.ts). The branch manager has them; head office has everything already.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['catalog:import', 'user:import', 'batch:import', 'attendance:import']) AS x ORDER BY x)
WHERE key = 'branch_manager';
