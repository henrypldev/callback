CREATE TABLE `imap_logins` (
	`user_id` text PRIMARY KEY NOT NULL,
	`host` text NOT NULL,
	`username` text NOT NULL,
	`password` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
