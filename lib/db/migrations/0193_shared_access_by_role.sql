-- Working in a second branch now follows the person's role permissions. A Jalandhar online counselor switched to Mohali
-- saw only their own leads and students there ("own work only"), even though their role allows all registrations.
-- Now every role counts as branch-wide except Branch Manager: a shared person sees in each of their branches what their
-- role ticks allow. A branch manager would run the other branch (its staff, roles, settings), so head office still opens
-- that by hand. "Own work only" stays a choice head office can make for one person in one branch.
-- Same rule as sharedAccess in modules/branches/service.ts.
CREATE OR REPLACE FUNCTION app_branch_wide_role(r text) RETURNS boolean LANGUAGE sql IMMUTABLE AS
  $$ SELECT r <> 'branch_manager' $$;--> statement-breakpoint
-- people already shared: full access, unless head office last chose "own work only" for them in that branch by hand
UPDATE user_branches ub SET access = 'full'
WHERE ub.access <> 'full'
  AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = ub.user_id AND NOT app_branch_wide_role(ur.role))
  AND coalesce((SELECT a.after ->> 'access' FROM audit_logs a
                WHERE a.action = 'set_staff_access' AND a.entity = 'branch'
                  AND a.entity_id = ub.branch_id::text AND a.after ->> 'userId' = ub.user_id::text
                ORDER BY a.at DESC LIMIT 1), 'full') <> 'own';
