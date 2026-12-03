-- Trainers and academic managers (branch and online) do teaching work: they had HR ticks (every employee's attendance,
-- leaves, team groups, cards & readers) that are for HR and the branch manager. Everyone keeps their own attendance,
-- leaves and payslips in My HR without any tick. Lead work never belonged to these roles either.
UPDATE roles SET permissions = ARRAY(
    SELECT p FROM unnest(permissions) AS p
    WHERE p NOT LIKE 'staff:%' AND p NOT LIKE 'payroll:%'
      AND p NOT IN ('enquiry:read', 'call:read', 'lead:read', 'lead:assign', 'weblead:read', 'collegelead:read')
    ORDER BY p)
WHERE key IN ('trainer', 'academic_manager', 'virtual_academic_manager');
