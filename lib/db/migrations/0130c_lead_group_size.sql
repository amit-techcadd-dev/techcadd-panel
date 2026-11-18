-- A lead or random call can be for a group of students (a class, friends joining together): how many, when it is one.
-- NULL = one person. Set from the "Group of students" toggle on Random calls and Leads / Enquiries; carried over
-- when a call becomes an enquiry.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS group_size integer CHECK (group_size IS NULL OR group_size BETWEEN 2 AND 1000);--> statement-breakpoint
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS group_size integer CHECK (group_size IS NULL OR group_size BETWEEN 2 AND 1000);
