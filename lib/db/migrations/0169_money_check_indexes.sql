-- Money Check (and the nightly "reconcile" job) never finished on the live data: fee_ledger had no index on ref_id, so
-- "every payment has its ledger row" read the whole ledger once per payment (17k payments x 27k ledger rows, each
-- through the row rules). The ledger row of a payment / refund, a branch's ledger rows of one kind, a branch's
-- payments and receipts are now indexed.
CREATE INDEX IF NOT EXISTS fee_ledger_ref_idx ON fee_ledger (ref_id, entry_type);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS fee_ledger_branch_type_idx ON fee_ledger (branch_id, entry_type);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payments_branch_idx ON payments (branch_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS receipts_branch_idx ON receipts (branch_id);
