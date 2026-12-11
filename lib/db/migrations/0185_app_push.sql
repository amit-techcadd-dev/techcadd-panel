-- Phone notifications for the mobile app (Expo push). A phone that signs in registers its push token here; the
-- scheduler sends each person what is new on their bell (tasks, leaves to approve, follow-ups, escalations…), the
-- attendance reminders (check in / check out) and their classes today, as they chose in the app's notification settings.
--   app_push_devices: one row per phone (token), owned by the user signed in on it; a phone that signs out or that
--     Expo says is no longer registered is removed.
--   app_push_state: per person, what they want (prefs), the bell counts last sent (so only what grew is sent) and the
--     reminders already sent today (so none goes twice).
CREATE TABLE app_push_devices (
	token text PRIMARY KEY,
	user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	platform text NOT NULL DEFAULT 'android',
	created_at timestamptz NOT NULL DEFAULT now(),
	last_seen_at timestamptz NOT NULL DEFAULT now(),
	CONSTRAINT app_push_devices_platform_ck CHECK (platform IN ('android', 'ios')),
	CONSTRAINT app_push_devices_token_ck CHECK (length(token) BETWEEN 10 AND 300)
);--> statement-breakpoint
CREATE INDEX app_push_devices_user_idx ON app_push_devices (user_id);--> statement-breakpoint
CREATE TABLE app_push_state (
	user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
	prefs jsonb NOT NULL DEFAULT '{}'::jsonb,
	last_alerts jsonb,
	sent_day date,
	sent_keys text[] NOT NULL DEFAULT '{}',
	updated_at timestamptz NOT NULL DEFAULT now()
);--> statement-breakpoint
ALTER TABLE app_push_devices ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app_push_devices FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app_push_state ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app_push_state FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- a person sees and changes only their own; the scheduler (system) all of them
CREATE POLICY app_push_devices_own ON app_push_devices FOR ALL USING (app_role() = 'system' OR user_id = app_user()) WITH CHECK (app_role() = 'system' OR user_id = app_user());--> statement-breakpoint
CREATE POLICY app_push_state_own ON app_push_state FOR ALL USING (app_role() = 'system' OR user_id = app_user()) WITH CHECK (app_role() = 'system' OR user_id = app_user());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON app_push_devices, app_push_state TO techcadd_app;
