-- users.is_student (0156) marks a student login once the student role is given, and keeps it: removing roles (Settings
-- -> Reset everything, a script that re-grants roles) must not turn a student login into a "staff" one, which would
-- clash with the staff login that shares its e-mail (unique e-mail per kind). A login is a student one for good.
CREATE OR REPLACE FUNCTION users_sync_is_student() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'DELETE' AND NEW.role = 'student' THEN
    UPDATE users SET is_student = true WHERE id = NEW.user_id AND NOT is_student;
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS user_roles_is_student ON user_roles;--> statement-breakpoint
CREATE TRIGGER user_roles_is_student AFTER INSERT OR UPDATE OF role ON user_roles FOR EACH ROW EXECUTE FUNCTION users_sync_is_student();
