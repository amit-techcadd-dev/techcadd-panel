-- In a branch shared with someone for their own work only (user_branches.access = 'own', the default), the Leads page
-- showed only the leads they added or were given, while Web Leads showed every website form of that branch: the two
-- pages did not match. Now whoever has the Website leads tick (weblead:read) also sees, on Leads, the leads that came
-- from that branch's website forms - nothing Web Leads was not already showing them.
CREATE INDEX IF NOT EXISTS web_leads_enquiry_idx ON web_leads (enquiry_id);--> statement-breakpoint
DROP POLICY IF EXISTS own_only ON enquiries;--> statement-breakpoint
CREATE POLICY own_only ON enquiries AS RESTRICTIVE FOR SELECT USING (
  NOT app_own_only() OR created_by = app_user() OR assigned_to = app_user()
  OR ((SELECT app_has_perm('weblead:read')) AND EXISTS (SELECT 1 FROM web_leads w WHERE w.enquiry_id = enquiries.id)));
