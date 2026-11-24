-- The salary slip as head office lays it out: on the company letterhead, with the stamp.
-- 1. Salary: Conveyance and Fuel Allowance beside Basic, HRA and the other allowances; how the salary is paid
--    (Cash, Bank transfer, UPI, Cheque) - printed as "Mode" on the slip.
-- 2. Payslip: those two earnings (full month and earned), the mode, the joining date and the branch's place as they
--    were that month.
-- 3. Payroll settings (per branch): which letter company's letterhead the slips print on (Letter Templates →
--    Companies; none: the default company), and the stamp (with signature) printed at the foot (none: that company's
--    stamp). Payroll → Payslip design.
ALTER TABLE hr_salaries ADD COLUMN IF NOT EXISTS conveyance integer DEFAULT 0 NOT NULL CHECK (conveyance >= 0 AND conveyance <= 1000000000);--> statement-breakpoint
ALTER TABLE hr_salaries ADD COLUMN IF NOT EXISTS fuel integer DEFAULT 0 NOT NULL CHECK (fuel >= 0 AND fuel <= 1000000000);--> statement-breakpoint
ALTER TABLE hr_salaries ADD COLUMN IF NOT EXISTS pay_mode text DEFAULT 'bank' NOT NULL CHECK (pay_mode IN ('cash', 'bank', 'upi', 'cheque'));--> statement-breakpoint

ALTER TABLE hr_payslips ADD COLUMN IF NOT EXISTS conveyance integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE hr_payslips ADD COLUMN IF NOT EXISTS fuel integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE hr_payslips ADD COLUMN IF NOT EXISTS earned_conveyance integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE hr_payslips ADD COLUMN IF NOT EXISTS earned_fuel integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE hr_payslips ADD COLUMN IF NOT EXISTS pay_mode text DEFAULT 'bank' NOT NULL;--> statement-breakpoint
ALTER TABLE hr_payslips ADD COLUMN IF NOT EXISTS joining_date date;--> statement-breakpoint
ALTER TABLE hr_payslips ADD COLUMN IF NOT EXISTS location text;--> statement-breakpoint

ALTER TABLE hr_payroll_settings ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES letter_companies(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE hr_payroll_settings ADD COLUMN IF NOT EXISTS stamp bytea;--> statement-breakpoint
ALTER TABLE hr_payroll_settings ADD COLUMN IF NOT EXISTS stamp_mime text CHECK (stamp_mime IS NULL OR stamp_mime IN ('image/png', 'image/jpeg'));
