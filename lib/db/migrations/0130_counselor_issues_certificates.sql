-- Counselors issue certificates (and turn down a request) too: certificate:approve and certificate:reject for the
-- counselor role. Issuing still needs accounts to have cleared the fees (a counselor has no certificate:clear).
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['certificate:approve', 'certificate:reject']) AS x ORDER BY x)
WHERE key = 'counselor';
