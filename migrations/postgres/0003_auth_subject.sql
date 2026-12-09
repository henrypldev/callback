-- Sign-in moves to a provider-neutral subject ("clerk:user_…", "google:…"),
-- so the app can sit behind Clerk, Google or anything else. Existing Google
-- ids keep working under the "google:" prefix.
ALTER TABLE "users" RENAME COLUMN "google_sub" TO "auth_subject";--> statement-breakpoint
UPDATE "users" SET "auth_subject" = 'google:' || "auth_subject" WHERE "auth_subject" IS NOT NULL;--> statement-breakpoint
ALTER INDEX "users_google_sub_uq" RENAME TO "users_auth_subject_uq";
