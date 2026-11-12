-- Every built-in role gets the ticks its job needs (matches DEFAULT_ROLES in lib/auth/permissions.ts). Ticks are only
-- ADDED, so anything head office ticked or unticked by hand stays; a description is updated only if it was never changed.
-- Two new job roles: Campus Coordinator (Campus Connect, college leads, seminars) and Marketing (leads in and out).
-- Academic Manager
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['announcement:create', 'announcement:delete', 'attendance:import', 'batch:import', 'catalog:import', 'certdesign:update', 'helpdesk:read', 'helpdesk:update', 'printing:read', 'registration:complete', 'share:approve', 'share:create']) AS x ORDER BY x)
WHERE key = 'academic_manager';--> statement-breakpoint
UPDATE roles SET description = 'Runs the teaching side: courses, batches and their trainers, attendance, tests and capstones, syllabus and notes; requests certificates and internship letters; notices and students’ questions.' WHERE key = 'academic_manager' AND description = 'Courses, batches, trainers, attendance, grades; requests certificates.';--> statement-breakpoint
-- Counselor
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['collegelead:read', 'collegelead:update', 'event:read', 'lead:read', 'report:read', 'transfer:create', 'weblead:read', 'weblead:update']) AS x ORDER BY x)
WHERE key = 'counselor';--> statement-breakpoint
UPDATE roles SET description = 'Enquiries and admissions: works their leads (handed-out, website and college ones), registers students, collects fee payments and asks accounts for fee changes; requests transfers, classes, certificates and internship letters.' WHERE key = 'counselor' AND description = 'Enquiries and admissions; collects fee payments and asks accounts for fee changes; requests certificates and internship letters.';--> statement-breakpoint
-- Telecaller
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['announcement:read', 'collegelead:read', 'reglink:create', 'reglink:read', 'weblead:read']) AS x ORDER BY x)
WHERE key = 'telecaller';--> statement-breakpoint
UPDATE roles SET description = 'Calls the leads assigned to them (from any branch), records the outcome and the next follow-up, and sends a registration link to those who join.' WHERE key = 'telecaller' AND description = 'Calls the leads assigned to them (from any branch) and records the outcome.';--> statement-breakpoint
-- Accountant
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['expense:budget', 'expense:delete', 'expense:import', 'fee:approve', 'fee:import', 'fee:refund', 'printing:read']) AS x ORDER BY x)
WHERE key = 'accountant';--> statement-breakpoint
UPDATE roles SET description = 'Accounts: checks the fees admissions collects (remarks to fix), approves fee changes and discounts, reverses wrong entries and records refunds; clears fees and issues certificates; keeps expenses and budgets.' WHERE key = 'accountant' AND description = 'Checks the fees admissions collects (remarks to fix), approves fee changes and discounts; clears fees and issues course and project certificates.';--> statement-breakpoint
-- HR
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['user:export', 'user:read', 'user:update']) AS x ORDER BY x)
WHERE key = 'hr';--> statement-breakpoint
UPDATE roles SET description = 'People: the staff list and their contacts, and the interns, whose selection letters and completion certificates they issue.' WHERE key = 'hr' AND description = 'Interns: adds them and issues internship selection letters and completion certificates.';--> statement-breakpoint
-- Trainer
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['event:read']) AS x ORDER BY x)
WHERE key = 'trainer';--> statement-breakpoint
UPDATE roles SET description = 'Their own batches: classes and syllabus, notes, attendance, tests and marks, capstone sign-off and students’ project help.' WHERE key = 'trainer' AND description = 'Their own batches: attendance, grades and capstone sign-off.';--> statement-breakpoint
-- Support Team
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['helpdesk:read', 'helpdesk:update']) AS x ORDER BY x)
WHERE key = 'support';--> statement-breakpoint
UPDATE roles SET description = 'Answers questions: sees students, fees, receipts and certificates (read-only) and answers help-desk tickets.' WHERE key = 'support' AND description = 'Read-only view of students, fees, receipts and certificates to answer questions.';--> statement-breakpoint
-- Student Help Desk
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['announcement:create', 'helpdesk:assign', 'helpdesk:export', 'helpdesk:read', 'helpdesk:update']) AS x ORDER BY x)
WHERE key = 'helpdesk';--> statement-breakpoint
UPDATE roles SET description = 'Helps enrolled students: answers and assigns their tickets; their fees, receipts, attendance, certificate and internship requests; posts notices.' WHERE key = 'helpdesk' AND description = 'Helps enrolled students: their fees, receipts, attendance and certificate requests.';--> statement-breakpoint
-- Front Desk
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['announcement:read', 'event:read', 'reglink:create', 'reglink:read']) AS x ORDER BY x)
WHERE key = 'front_desk';--> statement-breakpoint
UPDATE roles SET description = 'Walk-ins: logs calls and enquiries, and gives a registration link to those who join.' WHERE key = 'front_desk' AND description = 'Walk-ins: logs calls and enquiries.';--> statement-breakpoint
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('campus_coordinator', 'Campus Coordinator', 'Works with colleges (Campus Connect): verifies college sign-ups, answers their bookings and messages, assigns the team, runs the seminars and adds the college leads they bring.', 'staff', false, ARRAY['announcement:read', 'campus:approve', 'campus:assign', 'campus:complete', 'campus:create', 'campus:export', 'campus:plan', 'campus:read', 'campus:staff', 'campus:update', 'catalog:read', 'certdesign:read', 'certdesign:update', 'collegelead:create', 'collegelead:export', 'collegelead:read', 'collegelead:update', 'event:create', 'event:export', 'event:read', 'event:update']::text[], true)
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('marketing', 'Marketing', 'Brings leads in and hands them out: website and college leads, lead distribution to telecallers and counselors, bulk WhatsApp, seminars and the lead reports (no money).', 'staff', false, ARRAY['announcement:read', 'broadcast:create', 'broadcast:read', 'call:export', 'call:import', 'call:read', 'catalog:read', 'certdesign:read', 'certdesign:update', 'collegelead:create', 'collegelead:export', 'collegelead:read', 'collegelead:update', 'enquiry:create', 'enquiry:export', 'enquiry:followup', 'enquiry:import', 'enquiry:read', 'enquiry:status', 'enquiry:update', 'event:create', 'event:export', 'event:read', 'event:update', 'lead:assign', 'lead:read', 'report:export', 'report:read', 'weblead:delete', 'weblead:export', 'weblead:read', 'weblead:update']::text[], true)
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint
