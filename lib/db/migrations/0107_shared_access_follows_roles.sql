-- 0106 gave full access in a second branch to anyone holding a branch-wide role. Three holes, closed here:
-- 1. a counselor who is ALSO accountant got full access, so their counselor powers covered every lead there: full now
--    needs EVERY role to be branch-wide;
-- 2. a branch manager got the other branch to run (its staff, roles, settings): head office opens that by hand;
-- 3. the access stayed when roles changed: Mohali's manager turning a shared accountant into a counselor gave Phagwara a
--    counselor who sees all its leads. Now a role GIVEN re-decides it: by head office, full when every role is
--    branch-wide, else own work; by anyone else, never more than own work (one branch does not open another).
-- Same list as BRANCH_WIDE_ROLES in modules/branches/service.ts.
CREATE OR REPLACE FUNCTION app_branch_wide_role(r text) RETURNS boolean LANGUAGE sql IMMUTABLE AS
  $$ SELECT r IN ('academic_manager', 'accountant', 'support', 'helpdesk', 'printing') $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_branch_wide_role(text) TO techcadd_app;--> statement-breakpoint

CREATE OR REPLACE FUNCTION user_roles_shared_access() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  by_head_office boolean := app_is_super();
  was text := current_setting('app.is_super', true);
BEGIN
  -- user_branches is written by head office only (RLS): act as head office for this one change, then put it back
  PERFORM set_config('app.is_super', 'true', true);
  IF by_head_office AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = NEW.user_id AND NOT app_branch_wide_role(ur.role)) THEN
    UPDATE user_branches SET access = 'full' WHERE user_id = NEW.user_id AND access <> 'full';
  ELSE
    UPDATE user_branches SET access = 'own' WHERE user_id = NEW.user_id AND access <> 'own';
  END IF;
  PERFORM set_config('app.is_super', coalesce(was, ''), true);
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER user_roles_shared_access AFTER INSERT ON user_roles FOR EACH ROW EXECUTE FUNCTION user_roles_shared_access();--> statement-breakpoint

-- mend what 0106 (and sharing since) opened too wide: shares made since own work exists (0076) that are full although
-- not every role is branch-wide, unless head office chose full for that person in that branch by hand
UPDATE user_branches ub SET access = 'own'
WHERE ub.access = 'full' AND ub.created_at >= '2026-10-13 11:47:49+05:30'
  AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = ub.user_id AND NOT app_branch_wide_role(ur.role))
  AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.action = 'set_staff_access' AND a.entity = 'branch'
                  AND a.entity_id = ub.branch_id::text AND a.after ->> 'userId' = ub.user_id::text AND a.after ->> 'access' = 'full');
