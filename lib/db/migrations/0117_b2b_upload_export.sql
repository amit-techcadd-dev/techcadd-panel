-- B2B: staff may also upload leads for a partner (the tick b2b:import), which puts rows in b2b_leads: the inbox's
-- policy lets them in. Head office holds b2b:import and b2b:export already (every tick).
DROP POLICY IF EXISTS b2b_leads_staff ON b2b_leads;--> statement-breakpoint
CREATE POLICY b2b_leads_staff ON b2b_leads FOR ALL USING (app_is_super() OR app_has_perm('b2b:read')) WITH CHECK (app_is_super() OR app_has_perm('b2b:assign') OR app_has_perm('b2b:import'));
