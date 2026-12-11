CREATE TABLE `activity` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`application_id` text,
	`company` text,
	`role` text,
	`at` integer NOT NULL,
	`actor_kind` text NOT NULL,
	`actor` text NOT NULL,
	`kind` text NOT NULL,
	`change` text NOT NULL,
	`confidence` real,
	`evidence` text,
	`email_id` text,
	`undone_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `activity_user_at_idx` ON `activity` (`user_id`,`at`);--> statement-breakpoint
CREATE INDEX `activity_application_idx` ON `activity` (`application_id`);--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`name` text NOT NULL,
	`role` text,
	`email` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contacts_application_idx` ON `contacts` (`application_id`);--> statement-breakpoint
CREATE TABLE `notes` (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`title` text,
	`body` text NOT NULL,
	`author` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notes_application_idx` ON `notes` (`application_id`);--> statement-breakpoint
CREATE TABLE `preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`application_id` text,
	`company` text,
	`role` text,
	`asked_by_kind` text NOT NULL,
	`asked_by` text NOT NULL,
	`text` text NOT NULL,
	`yes_label` text NOT NULL,
	`no_label` text NOT NULL,
	`proposal` text NOT NULL,
	`confidence` real,
	`evidence` text,
	`email_id` text,
	`also_in_chat` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`answer` text,
	`answered_at` integer,
	`answered_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`email_id`) REFERENCES `emails`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `questions_user_idx` ON `questions` (`user_id`,`answer`);--> statement-breakpoint
CREATE INDEX `questions_application_idx` ON `questions` (`application_id`);--> statement-breakpoint
ALTER TABLE `agent_tokens` ADD `client` text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE `applications` ADD `salary` text;--> statement-breakpoint
ALTER TABLE `applications` ADD `follow_up_at` integer;--> statement-breakpoint
ALTER TABLE `applications` ADD `follow_up_label` text;--> statement-breakpoint
ALTER TABLE `users` ADD `activity_seen_at` integer;--> statement-breakpoint
-- Hand-written: status_events becomes the activity log. A first event
-- (no from_status) is "created"; a manual one was you, an email one the
-- inbox, quoting the email's snippet as its evidence.
INSERT INTO `activity` (`id`, `user_id`, `application_id`, `company`, `role`, `at`, `actor_kind`, `actor`, `kind`, `change`, `confidence`, `evidence`, `email_id`, `undone_at`)
SELECT
	se.`id`,
	a.`user_id`,
	se.`application_id`,
	a.`company`,
	a.`role`,
	se.`created_at`,
	CASE se.`source` WHEN 'email' THEN 'inbox' ELSE 'you' END,
	CASE se.`source` WHEN 'email' THEN json_object('kind', 'inbox') ELSE json_object('kind', 'you', 'via', NULL) END,
	CASE WHEN se.`from_status` IS NULL THEN 'created' ELSE 'status' END,
	CASE
		WHEN se.`from_status` IS NULL THEN json_object('kind', 'created', 'status', se.`to_status`)
		ELSE json_object('kind', 'status', 'from', se.`from_status`, 'to', se.`to_status`)
	END,
	CASE WHEN se.`source` = 'email' THEN e.`intent_confidence` END,
	CASE WHEN e.`id` IS NOT NULL THEN json_object(
		'emailId', e.`id`,
		'from', coalesce(e.`from_name`, e.`from_address`),
		'before', coalesce(e.`snippet`, ''),
		'hit', '',
		'after', ''
	) END,
	se.`email_id`,
	NULL
FROM `status_events` se
JOIN `applications` a ON a.`id` = se.`application_id`
LEFT JOIN `emails` e ON e.`id` = se.`email_id`;
--> statement-breakpoint
-- What happened before the upgrade isn't news.
UPDATE `users` SET `activity_seen_at` = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER);
--> statement-breakpoint
DROP TABLE `status_events`;
