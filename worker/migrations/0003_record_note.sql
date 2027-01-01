-- Add optional detail note column to records for sub-item / receipt reference memos
ALTER TABLE records ADD COLUMN note TEXT NOT NULL DEFAULT '';
