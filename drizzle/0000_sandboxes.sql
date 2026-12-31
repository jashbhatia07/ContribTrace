CREATE TABLE sandboxes (
  id TEXT PRIMARY KEY NOT NULL,
  expires INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  changes TEXT NOT NULL DEFAULT '[]'
);
--> statement-breakpoint
CREATE INDEX sandbox_expiry ON sandboxes(expires);
