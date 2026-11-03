-- Deleting a college from Campus Connect (modules/campus/service.ts, deleteCollege), for those with its own tick.
-- Only the rows that go with a college that never really started; the service refuses anything with history.
GRANT DELETE ON colleges, campus_contacts, campus_bookings, campus_messages TO techcadd_app;--> statement-breakpoint
CREATE POLICY colleges_delete ON colleges FOR DELETE USING (app_is_super() OR app_has_perm('campus:delete'));--> statement-breakpoint
-- These tables' staff policies are FOR ALL with "campus:read": seeing them must not be enough to delete from them.
CREATE POLICY campus_contacts_delete_guard ON campus_contacts AS RESTRICTIVE FOR DELETE USING (app_is_super() OR app_has_perm('campus:delete'));--> statement-breakpoint
CREATE POLICY campus_bookings_delete_guard ON campus_bookings AS RESTRICTIVE FOR DELETE USING (app_is_super() OR app_has_perm('campus:delete'));--> statement-breakpoint
CREATE POLICY campus_messages_delete_guard ON campus_messages AS RESTRICTIVE FOR DELETE USING (app_is_super() OR app_has_perm('campus:delete'));--> statement-breakpoint
-- Who runs colleges and accounts today gets the new tick.
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['campus:delete']) AS x ORDER BY x)
WHERE key = 'super_admin' OR ('campus:update' = ANY(permissions) AND 'campus:staff' = ANY(permissions));
