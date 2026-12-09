CREATE TABLE "inboxes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"received" integer DEFAULT 0 NOT NULL,
	"matched" integer DEFAULT 0 NOT NULL,
	"last_received_at" timestamp with time zone,
	"last_forwarded_by" text,
	"forwarding_code" text,
	"forwarding_url" text,
	"forwarding_requested_by" text,
	"forwarding_requested_at" timestamp with time zone,
	"forwarding_confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inboxes" ADD CONSTRAINT "inboxes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inboxes_user_uq" ON "inboxes" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inboxes_token_uq" ON "inboxes" USING btree ("token");