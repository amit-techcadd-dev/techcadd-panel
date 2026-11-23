-- (also: RM Team gets the Website leads tick, at the end)
-- Website leads on Leads for everyone working in the branch. In a branch shared for own work only, Leads showed a
-- website lead only to whoever had the Website leads tick (0130n); people working there without it did not see their
-- branch's website leads at all. Now every lead that came from a website form of the branch is seen by whoever works
-- in that branch (still only that branch: the branch rule is unchanged).
-- app_web_enquiry_ids(): the leads made from website forms. It reads web_leads as head office, so the rule works
-- for people who cannot open Web Leads (web_leads' own rules would otherwise hide the form).
CREATE OR REPLACE FUNCTION app_web_enquiry_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_super = 'true' SET app.own_only = 'false' AS
  $$ SELECT w.enquiry_id FROM web_leads w WHERE w.enquiry_id IS NOT NULL $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_web_enquiry_ids() TO techcadd_app;--> statement-breakpoint
DROP POLICY IF EXISTS own_only ON enquiries;--> statement-breakpoint
CREATE POLICY own_only ON enquiries AS RESTRICTIVE FOR SELECT USING (
  NOT app_own_only() OR created_by = app_user() OR assigned_to = app_user()
  OR id IN (SELECT app_web_enquiry_ids()));
--> statement-breakpoint
-- The RM Team role also sees Web Leads (the website forms it may be handed): the "Website leads" tick (weblead:read).
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['weblead:read']) AS x ORDER BY x)
WHERE key = 'rm_team' AND NOT ('weblead:read' = ANY (permissions));
