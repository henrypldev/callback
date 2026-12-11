CREATE TABLE `agent_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job` text NOT NULL,
	`application_id` text,
	`company` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`trigger` text NOT NULL,
	`subject_key` text,
	`summary` text,
	`error` text,
	`cost_usd` real,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `agent_runs_status_idx` ON `agent_runs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `agent_runs_user_idx` ON `agent_runs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `agent_runs_subject_uq` ON `agent_runs` (`user_id`,`subject_key`);