-- "RM Team": the telecaller head who gets the calls and leads moved to the RM team (modules/leads/rm.ts), gives them to
-- telecallers, answers counselors' "give it back" requests, and follows the team (Transferred Leads, Team Progress,
-- Lead Distribution). Sees and works calls and leads; no money, fees or downloads.
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('rm_team', 'RM Team', 'Telecaller head: gets the calls and leads counselors did not close in time (Transferred Leads), gives them to telecallers, answers requests to get one back, and follows the team (Team Progress, Lead Distribution). No money.', 'staff', false,
  ARRAY['announcement:read', 'call:followup', 'call:read', 'call:update', 'catalog:read', 'enquiry:followup', 'enquiry:read', 'enquiry:status', 'enquiry:update', 'lead:assign', 'lead:read']::text[], true)
ON CONFLICT (key) DO NOTHING;--> statement-breakpoint

-- Who in a branch gets a call or lead moved to the RM team: an active RM Team user of that branch, the one with the
-- fewest open RM leads (then by name); null when the branch has none (it then waits for the branch manager / head office).
CREATE OR REPLACE FUNCTION app_rm_user_for(p_branch uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id FROM users u
  WHERE u.branch_id = p_branch AND u.is_active AND u.deleted_at IS NULL
    AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = 'rm_team')
  ORDER BY (SELECT count(*) FROM enquiries e WHERE e.assigned_to = u.id AND e.rm_at IS NOT NULL AND e.deleted_at IS NULL AND e.status NOT IN ('joined', 'not_joined', 'dead'))
         + (SELECT count(*) FROM calls k WHERE k.assigned_to = u.id AND k.rm_at IS NOT NULL AND k.deleted_at IS NULL AND k.enquiry_id IS NULL), u.name
  LIMIT 1
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_rm_user_for(uuid) TO techcadd_app;
