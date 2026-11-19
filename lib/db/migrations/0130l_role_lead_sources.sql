-- Which leads a role sees, by source (Roles & Permissions → Leads & enquiries → "Which leads"): NULL = every source (as
-- before); a list = only leads from those sources (e.g. only Walk-in, only Website). A person with several roles sees the
-- sources of all of them, and every source when any role has no limit. A lead given to them or added by them is always
-- theirs to see, whatever its source. Super admin always sees everything. Enforced by the database (policy lead_sources).
ALTER TABLE roles ADD COLUMN IF NOT EXISTS lead_sources uuid[];--> statement-breakpoint

-- the sources the current user may see, or NULL for all (read once per query: the policy calls it as a sub-select)
CREATE OR REPLACE FUNCTION app_lead_sources() RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' AS
  $$ SELECT CASE WHEN count(*) = 0 OR bool_or(r.lead_sources IS NULL OR r.kind = 'super') THEN NULL
       ELSE (SELECT array_agg(DISTINCT s) FROM user_roles ur2 JOIN roles r2 ON r2.key = ur2.role, unnest(r2.lead_sources) s WHERE ur2.user_id = app_user()) END
     FROM user_roles ur JOIN roles r ON r.key = ur.role WHERE ur.user_id = app_user() $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_lead_sources() TO techcadd_app;--> statement-breakpoint

DROP POLICY IF EXISTS lead_sources ON enquiries;--> statement-breakpoint
CREATE POLICY lead_sources ON enquiries AS RESTRICTIVE FOR SELECT USING (
  app_is_super() OR app_user() IS NULL OR (SELECT app_lead_sources()) IS NULL
  OR source_id = ANY ((SELECT app_lead_sources())::uuid[]) OR assigned_to = app_user() OR created_by = app_user());
