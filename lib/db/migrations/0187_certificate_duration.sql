-- The course length a certificate prints, chosen when it is issued: the course's own ("4 months"), or the time the
-- student actually took at their class hours ("2 months" for 4 hours a day instead of 2). null = the course's own, as
-- before. Set only when issuing (the INSERT): like the certificate number, it does not change after.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS duration_text text CHECK (duration_text IS NULL OR length(duration_text) BETWEEN 1 AND 40);
