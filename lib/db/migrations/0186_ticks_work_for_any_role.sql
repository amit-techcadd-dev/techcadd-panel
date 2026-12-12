-- A tick given in Roles & Permissions works for whoever holds it, not only for the head office login. These tables
-- let only head office write (some also read), so a role holding the tick opened the page and then saw an empty list
-- or got an error on every button. Each policy below is added beside the existing ones (nothing is narrowed); the
-- server still checks the same tick first.

-- Website leads: "Hand out" / "Import" (weblead:assign, weblead:import) work on every website lead, the ones with no
-- branch yet included; "Edit" / "Delete" on the branch's own website leads.
CREATE POLICY web_leads_read_tick ON web_leads FOR SELECT USING (app_has_perm('weblead:assign') OR app_has_perm('weblead:import'));--> statement-breakpoint
CREATE POLICY web_leads_insert_tick ON web_leads FOR INSERT WITH CHECK (app_has_perm('weblead:import'));--> statement-breakpoint
CREATE POLICY web_leads_update_tick ON web_leads FOR UPDATE
  USING (app_has_perm('weblead:assign') OR (app_has_perm('weblead:update') AND branch_id IS NOT NULL AND branch_id = app_branch()))
  WITH CHECK (app_has_perm('weblead:assign') OR (app_has_perm('weblead:update') AND branch_id IS NOT NULL AND branch_id = app_branch()));--> statement-breakpoint
CREATE POLICY web_leads_delete_tick ON web_leads FOR DELETE
  USING (app_has_perm('weblead:assign') OR (app_has_perm('weblead:delete') AND branch_id IS NOT NULL AND branch_id = app_branch()));--> statement-breakpoint

-- Lead categories: "Edit the catalog" adds, renames and switches them off; "Delete from the catalog" removes them.
CREATE POLICY lead_categories_tick ON lead_categories FOR ALL
  USING (app_has_perm('catalog:update') OR app_has_perm('catalog:delete'))
  WITH CHECK (app_has_perm('catalog:update') OR app_has_perm('catalog:delete'));--> statement-breakpoint

-- Courses and course categories: "Delete from the catalog" (the Recycle Bin's delete for good).
CREATE POLICY courses_delete_tick ON courses FOR DELETE USING (app_has_perm('catalog:delete'));--> statement-breakpoint
CREATE POLICY departments_delete_tick ON departments FOR DELETE USING (app_has_perm('catalog:delete'));--> statement-breakpoint

-- Letter companies (Letter Templates → Companies: name, letterhead, stamp): "Letters" in Settings.
CREATE POLICY letter_companies_tick ON letter_companies FOR ALL USING (app_has_perm('setting:letters')) WITH CHECK (app_has_perm('setting:letters'));--> statement-breakpoint

-- WhatsApp campaigns: "Set up campaigns", for a role that works for the whole institute (no branch), as the server asks.
CREATE POLICY wa_campaigns_tick ON wa_campaigns FOR ALL
  USING (app_has_perm('broadcast:campaigns') AND app_branch() IS NULL)
  WITH CHECK (app_has_perm('broadcast:campaigns') AND app_branch() IS NULL);
--> statement-breakpoint

-- Whoever hands leads out to branches (website, college and B2B leads) sees the list of branches to pick from.
CREATE POLICY branches_send_tick ON branches FOR SELECT USING (app_has_perm('weblead:assign') OR app_has_perm('collegelead:assign') OR app_has_perm('b2b:assign'));
--> statement-breakpoint

-- College leads: "Hand out" / "Import" work on every college lead, the ones with no branch yet included (as website leads).
CREATE POLICY college_leads_read_tick ON college_leads FOR SELECT USING (app_has_perm('collegelead:assign') OR app_has_perm('collegelead:import'));--> statement-breakpoint
CREATE POLICY college_leads_insert_tick ON college_leads FOR INSERT WITH CHECK (app_has_perm('collegelead:import'));--> statement-breakpoint
CREATE POLICY college_leads_update_tick ON college_leads FOR UPDATE USING (app_has_perm('collegelead:assign')) WITH CHECK (app_has_perm('collegelead:assign'));
--> statement-breakpoint

-- "Hand out leads" (Lead Distribution) works on leads and random calls: a role holding it sees them too
-- (lib/auth/permissions.ts NEEDS), as Roles & Permissions now ticks them with it.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['enquiry:read', 'call:read']) AS x ORDER BY x)
WHERE 'lead:assign' = ANY (permissions) AND NOT (ARRAY['enquiry:read', 'call:read'] <@ permissions);
