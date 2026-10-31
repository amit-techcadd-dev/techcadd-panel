-- Bulk Upload: the new "Bulk upload" tick in Random calls, Leads & enquiries, Admissions, Fees and Expenses (matches
-- DEFAULT_ROLES in lib/auth/permissions.ts): the branch manager has them; head office has everything already.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['call:import', 'enquiry:import', 'registration:import', 'fee:import', 'expense:import']) AS x ORDER BY x)
WHERE key = 'branch_manager';
