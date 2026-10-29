-- v_fee_balance, the same numbers, worked out per registration. It used to sum the WHOLE fee ledger grouped by
-- registration; joined to a list ("left join v_fee_balance fb on fb.registration_id = r.id"), and with row security
-- hiding how many rows there are, the planner compared every listed student with every balance: at ~9,400 students
-- that was ~88 million comparisons and 10-20 s for Certificate Requests / Issue Certificate, and seconds for every
-- list's headline counters (v_certificate_eligibility joins it). Now each student's ledger rows are summed through
-- the fee_ledger_reg_idx index, only for the students a query actually reads.
CREATE OR REPLACE VIEW v_fee_balance WITH (security_invoker = true) AS
SELECT r.id AS registration_id, r.branch_id, l.charged, l.discounted, l.paid, l.balance
FROM registrations r
CROSS JOIN LATERAL (
  SELECT
    COALESCE(SUM(x.amount) FILTER (WHERE x.entry_type = 'charge'), 0)::int AS charged,
    COALESCE(-SUM(x.amount) FILTER (WHERE x.entry_type = 'discount'), 0)::int AS discounted,
    COALESCE(-SUM(x.amount) FILTER (WHERE x.entry_type IN ('payment', 'adjustment', 'refund')), 0)::int AS paid,
    COALESCE(SUM(x.amount), 0)::int AS balance
  FROM fee_ledger x WHERE x.registration_id = r.id
) l;
