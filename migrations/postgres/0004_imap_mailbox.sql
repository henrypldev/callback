ALTER TABLE "mailboxes" ADD COLUMN "uid_validity" text;--> statement-breakpoint
ALTER TABLE "mailboxes" ADD COLUMN "last_uid" bigint;--> statement-breakpoint
ALTER TABLE "mailboxes" ADD COLUMN "remaining" integer DEFAULT 0 NOT NULL;