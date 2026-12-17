-- Row security asks "who is this" once per query, not per row: done by scripts/rls-once.mjs right after the migrations,
-- table by table. As one migration it locked every table at once and deadlocked with the people using the panel.
SELECT 1;
