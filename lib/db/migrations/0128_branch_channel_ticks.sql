-- Branch channels: head office chooses per branch whether its e-mail, WhatsApp and SMS go through the central settings
-- or the branch's own (app_config `channels@<branch id>`, `whatsapp@<branch id>`, `sms@<branch id>`; no table change).
-- New ticks, each given to the roles that held the tick the power rode on, so every role keeps what it could do:
-- setting:channels ("Branch channels") from setting:integrations (head office's e-mail, WhatsApp & connections);
-- branchmail:whatsapp and branchmail:sms ("Set up WhatsApp / SMS" of the branch) from branchmail:update (branch e-mail).
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['setting:channels']) AS x ORDER BY x)
WHERE key = 'super_admin' OR 'setting:integrations' = ANY(permissions);--> statement-breakpoint
UPDATE roles SET updated_at = now(), permissions = ARRAY(SELECT DISTINCT x FROM unnest(permissions || ARRAY['branchmail:whatsapp', 'branchmail:sms']) AS x ORDER BY x)
WHERE key = 'super_admin' OR 'branchmail:update' = ANY(permissions);
