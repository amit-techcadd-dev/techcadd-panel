-- A role can work without a branch (roles.no_branch): its work belongs to the whole institute, not to one branch, such as
-- Campus Connect (colleges are the institute's). A login holding ONLY such roles (or Super Admin) needs no branch; a
-- branch can still be given to it, e.g. to also see that branch's college leads.
ALTER TABLE roles ADD COLUMN IF NOT EXISTS no_branch boolean NOT NULL DEFAULT false;--> statement-breakpoint
UPDATE roles SET no_branch = true WHERE key = 'campus_coordinator';
