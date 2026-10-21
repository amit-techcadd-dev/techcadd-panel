-- Delete buttons on every list (modules/ops/remove.ts). The app may now delete these rows; which rows stays with each
-- table's own rules (its branch, or head office for the shared lists), and the module refuses anything accepted, issued,
-- signed up for or still in use. Messages of a ticket and offers on a help request go with it (ON DELETE CASCADE).
GRANT DELETE ON registration_transfers, student_shares, support_tickets, certificate_requests, internships, events, departments, lead_categories, help_requests TO techcadd_app;--> statement-breakpoint
DROP POLICY IF EXISTS help_requests_remove ON help_requests;--> statement-breakpoint
CREATE POLICY help_requests_remove ON help_requests FOR DELETE USING (app_is_super() OR branch_id = app_branch());
