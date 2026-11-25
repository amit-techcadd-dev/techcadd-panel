-- A manager (hr_employees.is_manager, 0144) gives tasks to the staff of every branch, not only their own: the task
-- insert rule lets them through (a task's branch is the receiver's).
CREATE OR REPLACE FUNCTION app_is_task_manager() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS
  $$ SELECT EXISTS (SELECT 1 FROM hr_employees e WHERE e.user_id = app_user() AND e.is_manager AND e.is_active) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_is_task_manager() TO techcadd_app;--> statement-breakpoint
DROP POLICY IF EXISTS tasks_insert ON tasks;--> statement-breakpoint
CREATE POLICY tasks_insert ON tasks FOR INSERT
  WITH CHECK (assigned_by = app_user() AND (app_is_super() OR branch_id = app_branch() OR app_is_task_manager()
    OR EXISTS (SELECT 1 FROM task_givers g WHERE g.giver_id = app_user() AND g.receiver_id = tasks.assigned_to)));
--> statement-breakpoint
-- the staff of every branch a manager may give tasks to: names, branch and roles only, and only for a manager (or head
-- office); anyone else gets nothing
CREATE OR REPLACE FUNCTION app_task_staff() RETURNS TABLE (id uuid, name text, branch_id uuid, branch text, roles text[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS
  $$ SELECT u.id, u.name, u.branch_id, (SELECT b.name FROM branches b WHERE b.id = u.branch_id),
       coalesce(array_agg(ur.role::text ORDER BY ur.role) FILTER (WHERE ur.role IS NOT NULL), '{}')
     FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.key = ur.role
     WHERE app_is_task_manager() AND u.deleted_at IS NULL AND u.is_active AND u.branch_id IS NOT NULL
     GROUP BY u.id, u.name, u.branch_id HAVING bool_and(r.kind = 'staff') ORDER BY u.name $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_task_staff() TO techcadd_app;
--> statement-breakpoint
-- a person's name for the task lists (who gave it, to whom, who commented): only the name. A task from head office or
-- from a manager of another branch otherwise vanished from the receiver's list (users shows a branch its own people).
CREATE OR REPLACE FUNCTION app_task_name(u uuid) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS
  $$ SELECT name FROM users WHERE id = u $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_task_name(uuid) TO techcadd_app;
