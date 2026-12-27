-- Add device metadata columns to sessions for active device visibility and remote logout
ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN device_label TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN ip_hint TEXT NOT NULL DEFAULT '';
