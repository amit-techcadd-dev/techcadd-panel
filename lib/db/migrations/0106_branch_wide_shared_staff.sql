-- An academic manager (or accountant, support, help desk, printing, branch manager) shared with a second branch got
-- "own work only" there by default: none of the branch's students is "theirs" (they did not admit them nor teach a
-- batch), so Registration, batches and fees showed nothing. Such roles work on the whole branch: their shares become
-- full access, except where head office chose "own work only" for that person in that branch by hand.
UPDATE user_branches ub SET access = 'full'
WHERE ub.access = 'own'
  AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = ub.user_id
              AND ur.role IN ('branch_manager', 'academic_manager', 'accountant', 'support', 'helpdesk', 'printing'))
  AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.action = 'set_staff_access' AND a.entity = 'branch'
                  AND a.entity_id = ub.branch_id::text AND a.after ->> 'userId' = ub.user_id::text AND a.after ->> 'access' = 'own');
