-- Hand-edited: self-hosted, single-user. Forwarding inboxes and Google
-- accounts are gone; Gmail API mailbox rows can't be resumed over IMAP.
DELETE FROM "mailboxes";--> statement-breakpoint
DROP TABLE "inboxes" CASCADE;--> statement-breakpoint
DROP INDEX "users_google_sub_uq";--> statement-breakpoint
ALTER TABLE "mailboxes" DROP COLUMN "refresh_token_enc";--> statement-breakpoint
ALTER TABLE "mailboxes" DROP COLUMN "window_seconds";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "google_sub";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "avatar_url";