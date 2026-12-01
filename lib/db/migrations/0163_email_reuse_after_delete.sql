-- A deleted user's e-mail can be reused. The unique index on (email, is_student) blocked it because it included
-- soft-deleted rows; now it covers only active (non-deleted) rows, so deleting a user frees their e-mail.
DROP INDEX IF EXISTS users_email_uq;--> statement-breakpoint
CREATE UNIQUE INDEX users_email_uq ON users (lower(email), is_student) WHERE deleted_at IS NULL;
