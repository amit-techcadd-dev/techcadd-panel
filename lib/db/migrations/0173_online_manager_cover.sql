-- Who runs a branch's online students. An Online Academic Manager (an active login whose role has "Online students"
-- (batch:online) and is limited to the Online mode) covers their home branch and the other branches they serve; one with
-- no home branch covers every branch. A covered branch's own academic manager sees its online batches and students but
-- does not change them (modules/academics/online-cover.ts); a branch nobody covers keeps running its online students itself.
-- Both functions read as head office (no loop through the row rules, as in 0167).

CREATE OR REPLACE FUNCTION app_online_covered(branch uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' AS
  $$ SELECT EXISTS (
       SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.key = ur.role
       WHERE u.is_active AND u.deleted_at IS NULL AND r.kind <> 'super'
         AND 'batch:online' = ANY (r.permissions) AND 'registration:modeonline' = ANY (r.permissions)
         AND NOT ('registration:modeoffline' = ANY (r.permissions))
         AND (u.branch_id IS NULL OR u.branch_id = branch OR EXISTS (SELECT 1 FROM user_branches ub WHERE ub.user_id = u.id AND ub.branch_id = branch))) $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_online_covered(uuid) TO techcadd_app;--> statement-breakpoint

-- the online batches (of any branch) that hold students of this branch: name, course, trainer, time, and how many of
-- them are this branch's. Only the batch's own facts and counts: no student is named.
CREATE OR REPLACE FUNCTION app_branch_online_batches(branch uuid)
  RETURNS TABLE (batch_id uuid, name text, course text, trainer text, start_time text, end_time text, days integer[], here integer, total integer, batch_branch text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
  SET app.is_super = 'true' SET app.own_only = 'false' SET app.batch_online = 'false' SET app.class_modes = '' AS
  $$ SELECT b.id, b.name, coalesce(c.title, d.name), u.name, to_char(b.start_time, 'HH24:MI'), to_char(b.end_time, 'HH24:MI'), b.days,
       (SELECT count(*)::int FROM batch_members m JOIN registrations r ON r.id = m.registration_id WHERE m.batch_id = b.id AND r.branch_id = branch),
       (SELECT count(*)::int FROM batch_members m WHERE m.batch_id = b.id), br.name
     FROM batches b JOIN departments d ON d.id = b.department_id LEFT JOIN courses c ON c.id = b.course_id
       LEFT JOIN users u ON u.id = b.trainer_id JOIN branches br ON br.id = b.branch_id
     WHERE b.is_online AND b.is_active AND b.deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM batch_members m JOIN registrations r ON r.id = m.registration_id WHERE m.batch_id = b.id AND r.branch_id = branch)
     ORDER BY b.start_time NULLS LAST, b.name $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_branch_online_batches(uuid) TO techcadd_app;
