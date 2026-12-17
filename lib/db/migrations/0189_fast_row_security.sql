-- Row security asks "who is this" (role, branch, person, ticks) once per query instead of once per row.
-- Every rule called app_is_super(), app_branch(), app_has_perm('...') and so on for each row it checked: counting
-- 120,000 log lines took a branch manager 0.2 s, twice what head office waited, and every list, search and counter of
-- branch staff paid the same. Written as (SELECT app_branch()) PostgreSQL works the answer out once and reuses it.
--
-- The rules themselves do not change: this only puts the call in brackets, rule by rule, from the text the database
-- holds now. The answers cannot change while a query runs (they read settings made for the transaction, withTenant.ts).
-- The last check takes the brackets out again and compares with the original, and stops the migration on any difference.
-- New rules should be written the same way: USING ((SELECT app_is_super()) OR branch_id = (SELECT app_branch())).
DO $$
DECLARE
  p record;
  u text; w text; u2 text; w2 text;
  -- one value, the same for every row: nothing taken from the row. Not already behind a SELECT (the sets, app_my_leads ...).
  flat constant text := '(?<!SELECT )(app_(?:is_super|branch|role|user|person|own_only|batch_online|sees_core|can_teach|is_branch_manager|is_task_manager)\(\)|app_has_perm\(''[a-z0-9_:]+''::text\))';
  lists constant text := '(?<!SELECT )(app_class_modes\(\))';
  ids constant text := '(?<!SELECT )(app_online_branches\(\))';
  back constant text := '\(\s*SELECT (app_[a-z_]+\([^()]*\)) AS app_[a-z_]+\)(::text\[\]|::uuid\[\])?';
  n int := 0;
BEGIN
  FOR p IN SELECT schemaname, tablename, policyname, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname LOOP
    u := regexp_replace(regexp_replace(regexp_replace(p.qual, flat, '(SELECT \1)', 'g'), lists, '((SELECT \1)::text[])', 'g'), ids, '((SELECT \1)::uuid[])', 'g');
    w := regexp_replace(regexp_replace(regexp_replace(p.with_check, flat, '(SELECT \1)', 'g'), lists, '((SELECT \1)::text[])', 'g'), ids, '((SELECT \1)::uuid[])', 'g');
    CONTINUE WHEN u IS NOT DISTINCT FROM p.qual AND w IS NOT DISTINCT FROM p.with_check;
    EXECUTE format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename)
      || CASE WHEN u IS NOT NULL THEN ' USING (' || u || ')' ELSE '' END
      || CASE WHEN w IS NOT NULL THEN ' WITH CHECK (' || w || ')' ELSE '' END;
    SELECT q.qual, q.with_check INTO u2, w2 FROM pg_policies q WHERE q.schemaname = p.schemaname AND q.tablename = p.tablename AND q.policyname = p.policyname;
    -- brackets and spaces aside, the rule must read exactly as before
    IF regexp_replace(regexp_replace(u2, back, '\1', 'g'), '[()\s]', '', 'g') IS DISTINCT FROM regexp_replace(regexp_replace(p.qual, back, '\1', 'g'), '[()\s]', '', 'g')
      OR regexp_replace(regexp_replace(w2, back, '\1', 'g'), '[()\s]', '', 'g') IS DISTINCT FROM regexp_replace(regexp_replace(p.with_check, back, '\1', 'g'), '[()\s]', '', 'g') THEN
      RAISE EXCEPTION 'policy % on % would change: % -> %', p.policyname, p.tablename, p.qual, u2;
    END IF;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'row security: % rules now ask once per query', n;
END $$;
