-- A student hired as an employee keeps their e-mail: one student login and one staff login may share it. The e-mail is
-- unique among student logins and among staff logins (is_student). At sign-in the password picks the login; when both
-- passwords are the same, the person chooses Staff panel or Student portal. The student app signs in to the student one.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_student boolean NOT NULL DEFAULT false;--> statement-breakpoint
UPDATE users u SET is_student = true WHERE EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'student');--> statement-breakpoint
DROP INDEX IF EXISTS users_email_uq;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users USING btree (email, is_student);--> statement-breakpoint
-- is_student follows the roles, whatever adds or removes the student role (portal login, seeds, imports)
CREATE OR REPLACE FUNCTION users_sync_is_student() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := COALESCE(NEW.user_id, OLD.user_id);
BEGIN
  IF COALESCE(NEW.role, OLD.role) = 'student' THEN
    UPDATE users SET is_student = EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = uid AND r.role = 'student') WHERE id = uid;
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS user_roles_is_student ON user_roles;--> statement-breakpoint
CREATE TRIGGER user_roles_is_student AFTER INSERT OR DELETE OR UPDATE OF role ON user_roles FOR EACH ROW EXECUTE FUNCTION users_sync_is_student();
