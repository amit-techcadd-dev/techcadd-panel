-- HR shared with more branches (Branches -> Staff -> share) did their HR work only in their home branch: in the others
-- they got "own work only" (HR was not a branch-wide role), so Employees, Staff Attendance and Leaves there were empty.
-- HR looks after every employee of a branch, like the accountant every fee: HR is now branch-wide, and so is Employee
-- (it has no records of anyone else's, so an HR who is also an Employee is not narrowed by it). Same list as
-- BRANCH_WIDE_ROLES in modules/branches/service.ts.
CREATE OR REPLACE FUNCTION app_branch_wide_role(r text) RETURNS boolean LANGUAGE sql IMMUTABLE AS
  $$ SELECT r IN ('academic_manager', 'accountant', 'support', 'helpdesk', 'printing', 'hr', 'employee') $$;--> statement-breakpoint
-- the HR already shared: full access in those branches now, when every role they hold is branch-wide
UPDATE user_branches ub SET access = 'full'
WHERE ub.access <> 'full'
  AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = ub.user_id AND ur.role = 'hr')
  AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = ub.user_id AND NOT app_branch_wide_role(ur.role));--> statement-breakpoint
-- New tick: HR -> "Any role for new employees" (staff:roles): adding an employee, HR may give any staff role, never
-- Super Admin (before: the Employee role only). Given to the HR role.
UPDATE roles SET permissions = array_append(permissions, 'staff:roles')
WHERE key = 'hr' AND NOT ('staff:roles' = ANY(permissions));
