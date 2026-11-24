-- "B2B Manager": one person who runs B2B for every branch instead of head office - partners and their logins and
-- commission %, the B2B inbox (send each partner lead to a branch or turn it down), bulk upload, payouts, the default
-- commission % (Settings → B2B) and the B2B downloads. The B2B screens already read and write every branch's B2B data
-- on the system connection once the tick is checked, so the person can belong to any branch. No other area's money.
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system)
VALUES ('b2b_manager', 'B2B Manager', 'Runs B2B for every branch, instead of head office: onboards business partners and gives them their login, edits them and their commission %, works the B2B inbox (sends each partner lead to a branch or turns it down), bulk-uploads partner leads, records payouts with proof, sets the default commission % and downloads the B2B sheets.', 'staff', false,
  ARRAY['announcement:read', 'b2b:assign', 'b2b:commission', 'b2b:create', 'b2b:export', 'b2b:import', 'b2b:payout', 'b2b:read', 'b2b:update', 'catalog:read']::text[], true)
ON CONFLICT (key) DO NOTHING;
