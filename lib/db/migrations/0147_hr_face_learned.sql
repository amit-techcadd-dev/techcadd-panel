-- The face check learns: after a check-in or check-out whose face matched strongly (and passed the live-face check),
-- that scan's face numbers are kept with the employee's enrolled looks (the last 6, only ones that add something new),
-- so the match follows the person's face over time (light, glasses, beard). Enrolling again clears them.
ALTER TABLE hr_face_profiles ADD COLUMN IF NOT EXISTS learned jsonb DEFAULT '[]'::jsonb NOT NULL;
