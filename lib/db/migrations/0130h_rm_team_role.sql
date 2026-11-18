-- "RM Team": the telecaller head who gets the calls and leads moved to the RM team (modules/leads/rm.ts), gives them to
-- telecallers, answers counselors' "give it back" requests, and follows the team (Transferred Leads, Team Progress,
-- Lead Distribution). Sees and works calls and leads; no money, fees or downloads.
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('rm_team', 'RM Team', 'Telecaller head: gets the calls and leads counselors did not close in time (Transferred Leads), gives them to telecallers, answers requests to get one back, and follows the team (Team Progress, Lead Distribution). No money.', 'staff', false,
  ARRAY['announcement:read', 'call:followup', 'call:read', 'call:update', 'catalog:read', 'enquiry:followup', 'enquiry:read', 'enquiry:status', 'enquiry:update', 'lead:assign', 'lead:read']::text[], true)
ON CONFLICT (key) DO NOTHING;
