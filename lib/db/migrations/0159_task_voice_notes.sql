-- Voice notes on tasks: recorded in the browser (the microphone) when giving a task or in the task's conversation, kept
-- as task files of an audio kind (WebM / Ogg from Chrome and Android, MP4 / M4A from iPhone, MP3 uploaded), 5 MB at
-- most like any task file. voice_secs: its length as recorded (shown beside the player; null for a file uploaded).
ALTER TABLE task_files DROP CONSTRAINT IF EXISTS task_files_mime_check;--> statement-breakpoint
ALTER TABLE task_files ADD CONSTRAINT task_files_mime_check CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'));--> statement-breakpoint
ALTER TABLE task_files ADD COLUMN IF NOT EXISTS voice_secs integer CHECK (voice_secs IS NULL OR (voice_secs >= 0 AND voice_secs <= 3600));
